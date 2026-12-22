/**
 * Boot: create the platform app with the registered games.
 * Everything heavy (games, maps, networking library) is loaded on demand.
 */
import '@fontsource/barlow-condensed/latin-600-italic.css';
import '@fontsource/barlow-condensed/latin-700-italic.css';
import '@fontsource/barlow-condensed/latin-800-italic.css';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow/latin-700.css';
import './platform/ui/styles.css';
import { App } from './platform/app';
import { GAMES } from './games/registry';

function fail(message: string) {
  const boot = document.getElementById('boot');
  if (boot) boot.innerHTML = `<div style="max-width:440px;text-align:center;padding:20px;line-height:1.5">${message}</div>`;
}

function hasWebGL2() {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

// Name tags and the speedometer are drawn with these before any text uses them.
for (const f of ['italic 800 30px "Barlow Condensed"', 'italic 700 30px "Barlow Condensed"', '600 16px Barlow']) void document.fonts?.load(f).catch(() => {});

if (!hasWebGL2()) {
  fail('Sorry — your browser or graphics driver does not support WebGL 2, which this game needs. Try an up-to-date Chrome, Edge, Firefox or Safari, and make sure hardware acceleration is turned on.');
} else {
  try {
    const app = new App(document.getElementById('app')!, GAMES);
    app.start();
    (window as any).__app = app; // handy for debugging in the console
  } catch (e) {
    console.error(e);
    fail(`Something went wrong while starting: ${e instanceof Error ? e.message : String(e)}`);
  }
}
