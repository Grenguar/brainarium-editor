const path = require("node:path");

const HtmlWebpackPlugin = require("html-webpack-plugin");

const renderer = require("./webpack.renderer.config");

/**
 * The renderer as a plain web bundle for `brainarium-server` (ADR-007). It is
 * the same entry and loaders Electron Forge uses; only the output differs.
 */
module.exports = {
  ...renderer,
  entry: "./src/renderer/index.tsx",
  mode: "production",
  output: {
    clean: true,
    filename: "[name].[contenthash].js",
    path: path.resolve(__dirname, "dist", "web"),
    publicPath: "/",
  },
  // PDF.js and CodeMirror are large by nature; the client is private and
  // served from a nearby host, so size hints would only be noise.
  performance: { hints: false },
  plugins: [new HtmlWebpackPlugin({ template: "./src/renderer/index.html" })],
  target: "web",
};
