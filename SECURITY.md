# Security and privacy

StagedImports checks relative import paths in a local Git index. Use trusted copies of Node, Git and this tool. Review unfamiliar repositories in an isolated environment. The scan does not run project scripts, load project parser plugins or stage changes.

## Sensitive output

Text and JSON reports can reveal file names, paths, module names and positions. Ignore rules can also contain identifying information. Replace private details with synthetic names before sharing a reproduction. Never attach an index, credentials, environment files or raw terminal history.

## Reporting a problem

If a scan executes project code, writes to the repository, contacts a network service or exposes unexpected contents, stop using the affected version. Use **Security → Report a vulnerability** on GitHub if available. Otherwise, request a private reporting channel in a new issue without including sensitive details or reproduction steps.

Include the affected version, the operating system, Git and Node versions, the observed effect and a minimal synthetic reproduction in the private report.
