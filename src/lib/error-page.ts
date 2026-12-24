export function renderErrorPage(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>This page didn't load</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
      body { font: 16px/1.5 "IBM Plex Sans", system-ui, -apple-system, sans-serif; background: #f4f6f5; color: #14211f; display: flex; flex-direction: column; min-height: 100vh; margin: 0; }
      .name { padding: 1rem 1.5rem; font-weight: 600; }
      .card { flex: 1; display: flex; flex-direction: column; justify-content: center; max-width: 36rem; width: 100%; margin: 0 auto; padding: 2rem 1.5rem; box-sizing: border-box; }
      h1 { font-size: 1.75rem; line-height: 1.2; margin: 0 0 0.75rem; }
      p { color: #51605d; margin: 0 0 2rem; }
      .actions { display: flex; gap: 0.75rem; flex-wrap: wrap; }
      a, button { padding: 0.75rem 1.25rem; border-radius: 0.25rem; font: inherit; font-weight: 500; cursor: pointer; text-decoration: none; border: 1px solid transparent; }
      .primary { background: #0f5c56; color: #fff; }
      .secondary { background: #fff; color: #14211f; border-color: #c9d2cf; }
      .water { height: 5rem; background: #2c7f8e; border-top: 2px solid #14211f; border-right: 14px solid #14211f; margin-right: 38%; }
    </style>
  </head>
  <body>
    <div class="name">Floodmark</div>
    <div class="card">
      <h1>This page didn't load</h1>
      <p>Something went wrong on our end. You can try refreshing or go back to the start.</p>
      <div class="actions">
        <button class="primary" onclick="location.reload()">Try again</button>
        <a class="secondary" href="/">Go to the start</a>
      </div>
    </div>
    <div class="water"></div>
  </body>
</html>`;
}
