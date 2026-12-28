import parser from '../vendor/babel-parser.cjs';
import { CheckError } from './errors.mjs';

export const isSource = file => /\.(?:[cm]?[jt]s|[jt]sx)$/i.test(file);
export const isTypeScript = file => /\.(?:[cm]?ts|tsx)$/i.test(file);

export const isDeclaration = file => /\.d\.[cm]?ts$/i.test(file);

function parse(source, file) {
  const plugins = ['decorators-legacy', 'importAttributes', 'deprecatedImportAssert'];
  if (isTypeScript(file)) {
    plugins.push(['typescript', { dts: isDeclaration(file) }]);
  }
  if (!isTypeScript(file) || /\.tsx$/i.test(file)) plugins.push('jsx');
  try {
    return parser.parse(source, {
      sourceType: 'unambiguous',
      createImportExpressions: true,
      attachComment: false,
      allowReturnOutsideFunction: true,
      plugins,
    }).program;
  } catch (error) {
    const { line, column } = error.loc ?? {};
    throw new CheckError('parse-error', 'Cannot parse this staged source. Check syntax or unsupported language features.', {
      file, ...(line ? { line, column: column + 1 } : {}),
    });
  }
}

const FUNCTIONS = new Set([
  'FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression',
  'ObjectMethod', 'ClassMethod', 'ClassPrivateMethod',
]);
const BLOCKS = new Set([
  'BlockStatement', 'StaticBlock', 'CatchClause', 'ForStatement', 'ForInStatement',
  'ForOfStatement', 'SwitchStatement', 'ClassExpression', 'TSModuleBlock',
]);

function bindsRequire(pattern) {
  switch (pattern?.type) {
    case 'Identifier': return pattern.name === 'require';
    case 'AssignmentPattern': return bindsRequire(pattern.left);
    case 'RestElement': return bindsRequire(pattern.argument);
    case 'TSParameterProperty': return bindsRequire(pattern.parameter);
    case 'ArrayPattern': return pattern.elements.some(bindsRequire);
    case 'ObjectPattern': return pattern.properties.some(prop => bindsRequire(prop.value ?? prop));
    default: return false;
  }
}

// Resolve ordinary lexical shadowing after traversal, so a declaration later
// in a block can still mask a prior call. No inferred aliases or dataflow.
function scopeOf(node, outer) {
  if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') {
    if (bindsRequire(node.id)) outer.bound = true;
  }
  if (FUNCTIONS.has(node.type)) {
    // Parameter defaults can see parameters and outer names. A var binding
    // hoisted inside the function body is invisible to those initializers.
    return { outer, body: node.body, bound: bindsRequire(node.id) || node.params.some(bindsRequire) };
  }
  if (BLOCKS.has(node.type)) {
    return {
      outer,
      varScope: outer.body === node || node.type === 'StaticBlock' || node.type === 'TSModuleBlock',
      bound: bindsRequire(node.param ?? node.id),
    };
  }
  if (node.type === 'VariableDeclaration' && !node.declare && node.declarations.some(decl => bindsRequire(decl.id))) {
    let scope = outer;
    if (node.kind === 'var') while (!scope.varScope) scope = scope.outer;
    scope.bound = true;
  }
  if (node.type === 'ImportDeclaration' && node.importKind !== 'type'
      && node.specifiers.some(spec => spec.importKind !== 'type' && bindsRequire(spec.local))) {
    outer.bound = true;
  }
  if (node.type === 'TSImportEqualsDeclaration' && node.importKind !== 'type' && bindsRequire(node.id)) outer.bound = true;
  return outer;
}

function unbound(scope) {
  for (; scope; scope = scope.outer) if (scope.bound) return false;
  return true;
}

function typeOnly(node) {
  return node.importKind === 'type' || node.exportKind === 'type'
    || Boolean(node.specifiers?.length && node.specifiers.every(spec =>
      spec.importKind === 'type' || spec.exportKind === 'type'));
}

export function imports(source, file) {
  const declaration = isDeclaration(file);
  const references = [];
  function record(kind, literal, types = false, scope) {
    let value;
    if (literal?.type === 'StringLiteral') value = literal.value;
    if (literal?.type === 'TemplateLiteral' && !literal.expressions.length) value = literal.quasis[0].value.cooked;
    if (typeof value !== 'string' || !/^\.\.?(?:[\\/]|$|[?#])/.test(value)) return;
    const { line, column } = literal.loc.start;
    // Do not emit query strings or fragments, even in JSON.
    const specifier = value.split(/[?#]/, 1)[0];
    references.push({ kind, specifier, line, column: column + 1, types: declaration || types, scope });
  }

  const pending = [{ node: parse(source, file), scope: { varScope: true, bound: false } }];
  while (pending.length) {
    const { node, scope: parent } = pending.pop();
    const scope = scopeOf(node, parent);
    switch (node.type) {
      case 'ImportDeclaration':
        record('import', node.source, typeOnly(node));
        break;
      case 'ExportAllDeclaration':
      case 'ExportNamedDeclaration':
        record('export', node.source, typeOnly(node));
        break;
      case 'ImportExpression':
        record('dynamic-import', node.source);
        break;
      case 'TSImportType':
        record('type-import', node.argument, true);
        break;
      case 'TSImportEqualsDeclaration':
        record('import-require', node.moduleReference?.expression, typeOnly(node));
        break;
      case 'OptionalCallExpression':
      case 'CallExpression':
        if (node.callee?.type === 'Identifier' && node.callee.name === 'require' && node.arguments.length === 1) {
          record('require', node.arguments[0], false, scope);
        }
        break;
    }
    // Method keys and decorators run outside the parameter scope. A switch
    // discriminant also runs before the lexical scope shared by its cases.
    const method = FUNCTIONS.has(node.type);
    for (const property of Object.values(node)) {
      const outside = (method && (property === node.key || property === node.decorators))
        || (node.type === 'SwitchStatement' && property === node.discriminant);
      const childScope = outside ? parent : scope;
      if (Array.isArray(property)) {
        for (const child of property) if (child?.type) pending.push({ node: child, scope: childScope });
      } else if (property?.type) {
        pending.push({ node: property, scope: childScope });
      }
    }
  }
  return references
    .filter(ref => unbound(ref.scope))
    .sort((a, b) => a.line - b.line || a.column - b.column)
    .map(({ scope, ...reference }) => reference);
}
