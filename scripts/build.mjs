import { build, context } from "esbuild";

const watch = process.argv.includes("--watch");

const shared = {
  bundle: true,
  sourcemap: true,
  logLevel: "info",
};

const extensionContext = await context({
  ...shared,
  entryPoints: ["src/extension.ts"],
  outfile: "out/extension.js",
  platform: "node",
  target: "node18",
  external: ["vscode"],
});

const webviewContext = await context({
  ...shared,
  entryPoints: ["src/webview/main.ts"],
  outfile: "media/webview.js",
  platform: "browser",
  target: "es2020",
  format: "iife",
  define: {
    "process.env.NODE_ENV": '"production"',
  },
});

if (watch) {
  await Promise.all([extensionContext.watch(), webviewContext.watch()]);
  console.log("TorchTrace build is watching for changes.");
} else {
  await Promise.all([extensionContext.rebuild(), webviewContext.rebuild()]);
  await Promise.all([extensionContext.dispose(), webviewContext.dispose()]);
}