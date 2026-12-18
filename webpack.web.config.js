const fs = require("node:fs");
const path = require("node:path");

const HtmlWebpackPlugin = require("html-webpack-plugin");

const renderer = require("./webpack.renderer.config");

/** Home-screen metadata for the web client only; Electron has its own icon. */
const WEB_APP_ASSETS = path.resolve(__dirname, "assets", "web");

class WebAppAssetsPlugin {
  apply(compiler) {
    const { RawSource } = compiler.webpack.sources;
    compiler.hooks.thisCompilation.tap("WebAppAssetsPlugin", (compilation) => {
      compilation.hooks.processAssets.tap(
        {
          name: "WebAppAssetsPlugin",
          stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL,
        },
        () => {
          const walk = (directory) => {
            for (const entry of fs.readdirSync(directory, {
              withFileTypes: true,
            })) {
              const absolute = path.join(directory, entry.name);
              if (entry.isDirectory()) {
                walk(absolute);
                continue;
              }
              compilation.fileDependencies.add(absolute);
              compilation.emitAsset(
                path
                  .relative(WEB_APP_ASSETS, absolute)
                  .split(path.sep)
                  .join("/"),
                new RawSource(fs.readFileSync(absolute)),
              );
            }
          };
          walk(WEB_APP_ASSETS);
        },
      );
    });
  }
}

/**
 * The renderer as a plain web bundle for `brainarium-server` (ADR-007). It is
 * the same entry and loaders Electron Forge uses; only the output differs.
 */
module.exports = {
  ...renderer,
  // Source maps would roughly quadruple what a phone downloads; debug the
  // Electron build instead.
  devtool: false,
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
  plugins: [
    new HtmlWebpackPlugin({
      template: "./src/renderer/index.html",
      webApp: true,
    }),
    new WebAppAssetsPlugin(),
  ],
  target: "web",
};
