The analysis engine the installer carries, installed on demand with uv (see
crates/jobs/src/install.rs): the engine's wheel and requirements.txt, its dependencies pinned
with hashes. `pnpm engine:bundle` makes them here (`pnpm build` runs it before packaging); only
this README is committed.
