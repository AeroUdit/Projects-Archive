/*
 * Project Archive Python worker — classic Web Worker build.
 * Uses Pyodide's documented pyodide.js global API rather than an ES-module
 * import. This is intentionally paired with new Worker(url) (no type:module)
 * in app.js.
 */

const PYODIDE_VERSION = "v314.0.8";
const PYODIDE_INDEX_URL = `https://cdn.jsdelivr.net/pyodide/${PYODIDE_VERSION}/full/`;
const PYODIDE_SCRIPT_URL = `${PYODIDE_INDEX_URL}pyodide.js`;

let pyodideReadyPromise = null;

async function getPyodide() {
  if (!pyodideReadyPromise) {
    pyodideReadyPromise = (async () => {
      try {
        importScripts(PYODIDE_SCRIPT_URL);
      } catch (error) {
        throw new Error(
          `Could not download Pyodide from ${PYODIDE_SCRIPT_URL}. ` +
          `Check that cdn.jsdelivr.net is reachable and not blocked by an extension, school network, or firewall. ` +
          `${error?.message || error}`
        );
      }

      if (typeof self.loadPyodide !== "function") {
        throw new Error(
          "Pyodide's script loaded, but loadPyodide() was not found. " +
          "Check the CDN response and the browser console."
        );
      }

      try {
        return await self.loadPyodide({ indexURL: PYODIDE_INDEX_URL });
      } catch (error) {
        throw new Error(
          `Pyodide runtime initialization failed: ${error?.stack || error?.message || error}`
        );
      }
    })();
  }
  return pyodideReadyPromise;
}

self.addEventListener("message", async (event) => {
  const { code, requestId } = event.data || {};
  if (!requestId) return;

  try {
    const pyodide = await getPyodide();
    const source = String(code ?? "");

    try {
      await pyodide.loadPackagesFromImports(source);
    } catch (error) {
      throw new Error(
        `Could not load one or more Python imports. Check whether the package is supported by Pyodide. ${error?.stack || error?.message || error}`
      );
    }

    pyodide.globals.set("__portfolio_user_code", source);

    const result = await pyodide.runPythonAsync(`
import sys, io, traceback, json, base64
_output = io.StringIO()
_old_stdout, _old_stderr = sys.stdout, sys.stderr
sys.stdout = _output
sys.stderr = _output

try:
    import matplotlib
    matplotlib.use("Agg")
except ModuleNotFoundError:
    pass

try:
    exec(compile(__portfolio_user_code, "uploaded_project.py", "exec"), {"__name__": "__main__"})
except BaseException:
    traceback.print_exc(file=_output)
finally:
    sys.stdout, sys.stderr = _old_stdout, _old_stderr

_plot_images = []
try:
    import matplotlib.pyplot as _plt
    for _number in list(_plt.get_fignums()):
        _buffer = io.BytesIO()
        _plt.figure(_number).savefig(_buffer, format="png", bbox_inches="tight", dpi=120)
        _plot_images.append(base64.b64encode(_buffer.getvalue()).decode("ascii"))
        _plt.close(_number)
except ModuleNotFoundError:
    pass
except Exception:
    traceback.print_exc(file=_output)

json.dumps({"stdout": _output.getvalue(), "plots": _plot_images})
`);

    self.postMessage({ requestId, ok: true, payload: JSON.parse(result) });
  } catch (error) {
    self.postMessage({
      requestId,
      ok: false,
      error: error?.stack || error?.message || String(error)
    });
  }
});
