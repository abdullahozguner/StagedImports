import { sandbox } from './support/fixture.mjs';

const repo = sandbox();
try {
  repo.init();
  repo.write('.gitignore', '.env.local.js\n');
  repo.write('src/App.tsx', [
    "import { Button } from './components/Button';",
    "import { title } from './Title.js';",
    "import settings from './.env.local.js';",
    'export const App = () => <Button>{title}</Button>;',
    '',
  ].join('\n'));
  repo.write('src/Components/Button.tsx', 'export const Button = () => <button />;\n');
  repo.write('src/Title.ts', "export const title = 'Hello';\n");
  repo.write('src/.env.local.js', 'export default {};\n');
  repo.stage('.gitignore', 'src/App.tsx', 'src/Components/Button.tsx');

  console.log('1. The staged app has three import problems.\n');
  const before = repo.check();
  if (before.status !== 1) throw new Error(before.stderr || 'Expected findings in the initial fixture.');
  process.stdout.write(before.stdout);

  repo.write('src/App.tsx', [
    "import { Button } from './Components/Button';",
    "import { title } from './Title.js';",
    'export const App = () => <Button>{title}</Button>;',
    '',
  ].join('\n'));
  repo.stage('src/App.tsx', 'src/Title.ts');

  console.log('\n2. Correct the case, stage Title.ts and remove the local-only import.\n');
  const after = repo.check();
  if (after.status !== 0) throw new Error(after.stderr || after.stdout);
  process.stdout.write(after.stdout);
} catch (error) {
  console.error('Demo failed. ' + error.message);
  process.exitCode = 2;
} finally {
  repo.dispose();
}
