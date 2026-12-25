/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "domain-sem-infra",
      comment:
        "O domain/ só importa domain/. Banco, fila, HTTP e bibliotecas ficam em adapters/.",
      severity: "error",
      from: {
        path: "^apps/api/src/modules/[^/]+/domain/",
        pathNot: "\\.test\\.ts$",
      },
      to: {
        pathNot: "^apps/api/src/modules/[^/]+/domain/",
      },
    },
    {
      name: "so-pela-porta-da-frente",
      severity: "error",
      from: {
        path: "^apps/api/src/modules/([^/]+)/",
      },
      to: {
        path: "^apps/api/src/modules/[^/]+/",
        pathNot: [
          "^apps/api/src/modules/$1/",
          "^apps/api/src/modules/[^/]+/index\\.ts$",
        ],
      },
    },
     {
      name: "packages-sem-apps",
      severity: "error",
      from: {
        path: "^packages/",
      },
      to: {
        path: "^/api/src/modules/[^/]+/",
      },
    },
  ],
  options: {
    // Enxerga também os `import type`, que somem na compilação.
    tsPreCompilationDeps: true,
    doNotFollow: { path: "node_modules" },
    // Só a dist dos nossos projetos: muita biblioteca mora em node_modules/<nome>/dist.
    exclude: { path: "^(apps|packages)/[^/]+/dist/" },
  },
};
