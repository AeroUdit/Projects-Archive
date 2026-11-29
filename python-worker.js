// Pyodide's current stable browser-worker example uses a module worker and
// this versioned jsDelivr URL. Keep this file beside index.html and app.js.
import { loadPyodide } from "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/pyodide.mjs";

const PYODIDE_INDEX_URL = "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/";
const pyodideReady = loadPyodide({ indexURL: PYODIDE_INDEX_URL });

self.addEventListener("message", async (event) => {
  const { code, requestId } = event.data || {};
  if (!requestId) return;

  try {
    const pyodide = await pyodideReady;
    const source = String(code ?? "");

    // Load packages referenced by import statements (for example numpy,
    // scipy, pandas or matplotlib) from the Pyodide package repository.
    await pyodide.loadPackagesFromImports(source);
    pyodide.globals.set("__portfolio_user_code", source);

    const result = await pyodide.runPythonAsync(`
import sys, io, traceback, json, base64
_output = io.StringIO()
_old_stdout, _old_stderr = sys.stdout, sys.stderr
sys.stdout = _output
sys.stderr = _output

# Select a non-interactive backend before executing uploaded code.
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
