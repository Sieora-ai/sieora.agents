import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";

const routes = ".next/types/routes.d.ts";
if (!existsSync(routes)) {
  mkdirSync(".next/types", { recursive: true });
  writeFileSync(routes, "export {};\n");
}

const tsc = spawnSync(process.execPath, ["./node_modules/typescript/bin/tsc", "--noEmit", "--pretty", "false"], {
  stdio: "inherit",
});
process.exit(tsc.status ?? 1);
