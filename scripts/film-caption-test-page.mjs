import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const esbuild = createRequire(require.resolve("tsx"))("esbuild");

// Use the actual project component and its CSS, with an in-memory parent for step changes.
export async function buildCaptionFixture() {
  const { outputFiles } = await esbuild.build({
    stdin: { contents: `
      import React, {useState} from "react";
      import {createRoot} from "react-dom/client";
      import {FilmStudioProductionPanel} from "./src/features/film-studio-project/film-studio-production-panel";
      function Fixture() {
        const [draft, setDraft] = useState(null);
        const [open, setOpen] = useState(true);
        return <><button id="switch" onClick={() => setOpen(!open)}>切换步骤</button>
          {open && <FilmStudioProductionPanel stage="final" projectId="owned-project" token="isolated-ui"
            projectTitle="晚班列车" timelineDraft={draft} onTimelineChange={setDraft} />}</>;
      }
      createRoot(document.getElementById("root")).render(<Fixture />);
    `, resolveDir: process.cwd(), sourcefile: "film-caption-fixture.tsx", loader: "tsx" },
    bundle: true, write: false, outdir: "out", jsx: "automatic",
    platform: "browser", format: "iife", define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent",
  });
  const js = outputFiles.find((file) => file.path.endsWith(".js")).text;
  const css = outputFiles.find((file) => file.path.endsWith(".css")).text;
  const html = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>*{box-sizing:border-box}body{font:14px "Microsoft YaHei",sans-serif;background:#f4f6fa;margin:24px 24px 24px 210px}button{cursor:pointer}#switch{margin-bottom:12px}</style><link rel="stylesheet" href="/app.css"><div id="root"></div><script src="/app.js"></script></html>';
  return { js, css, html };
}
