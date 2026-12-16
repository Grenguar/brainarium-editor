const path = require("node:path");

const webpack = require("webpack");

const rules = require("./webpack.rules");
const { version } = require("./package.json");

/** `brainarium-server` (ADR-007) as one Node bundle with no runtime deps. */
module.exports = {
  devtool: "source-map",
  entry: "./src/server/main.ts",
  mode: "production",
  module: { rules },
  node: { __dirname: false },
  optimization: { minimize: false },
  output: {
    clean: true,
    filename: "main.js",
    path: path.resolve(__dirname, "dist", "server"),
  },
  plugins: [
    new webpack.DefinePlugin({ BRAINARIUM_VERSION: JSON.stringify(version) }),
  ],
  resolve: {
    extensions: [".js", ".ts", ".json"],
  },
  target: "node24",
};
