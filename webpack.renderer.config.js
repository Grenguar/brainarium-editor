const rules = require("./webpack.rules");

/**
 * The renderer emits ES modules to webpack, so `import()` becomes its own
 * chunk: CodeMirror and PDF.js load on first use instead of with the app.
 * tsconfig keeps CommonJS for the main process and the server.
 */
const rendererRules = rules.map((rule) =>
  rule.use?.loader === "ts-loader"
    ? {
        ...rule,
        use: {
          ...rule.use,
          options: {
            ...rule.use.options,
            compilerOptions: { module: "esnext" },
          },
        },
      }
    : rule,
);

module.exports = {
  // The renderer CSP intentionally disallows eval. Use external source maps so
  // development bundles remain debuggable without requiring unsafe-eval.
  devtool: "source-map",
  module: { rules: rendererRules },
  output: {
    // Electron Forge writes each window to renderer/<name>/index.js and
    // loads the page from renderer/<name>/index.html. Lazy chunks live next
    // to it; "../" from the page reaches the renderer folder. Forge sets "/"
    // for the development server, and the web build sets its own output.
    chunkFilename: "main_window/chunks/[id].[contenthash].js",
    publicPath: "../",
  },
  resolve: {
    extensions: [".js", ".ts", ".jsx", ".tsx", ".json"],
  },
};
