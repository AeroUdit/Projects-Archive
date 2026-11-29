import { loadPyodide } from "https://cdn.jsdelivr.net/pyodide/v0.314.0/full/pyodide.mjs";

let pyodidePromise = loadPyodide();

self.addEventListener("message", async (event) => {
  const { code, requestId } = event.data || {};
  try {
    const pyodide = await pyodidePromise;
    await pyodide.loadPackagesFromImports(code);
    pyodide.globals.set("__portfolio_user_code", String(code));
    const result = await pyodide.runPythonAsync(`
import sys, io, traceback, json, base64
_output = io.StringIO()
_old_stdout, _old_stderr = sys.stdout, sys.stderr
sys.stdout = _output
sys.stderr = _output
_error = None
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
json.dumps({"stdout": _output.getvalue(), "plots": _plot_images})
`);
    self.postMessage({ requestId, ok: true, payload: JSON.parse(result) });
  } catch (error) {
    self.postMessage({ requestId, ok: false, error: error?.stack || error?.message || String(error) });
  }
});
