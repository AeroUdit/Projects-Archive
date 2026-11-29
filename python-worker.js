/*
 * Browser Python runner for Project Archive.
 * Runs inside a classic Web Worker so numerical work does not block the page.
 * Companion files are written into an isolated Pyodide virtual directory.
 */

const PYODIDE_VERSION = "v314.0.8";
const PYODIDE_INDEX_URL = `https://cdn.jsdelivr.net/pyodide/${PYODIDE_VERSION}/full/`;
const PYODIDE_SCRIPT_URL = `${PYODIDE_INDEX_URL}pyodide.js`;
const PROJECT_DIR = "/home/pyodide/project";
const MAX_FILES = 100;
const MAX_TOTAL_BYTES = 15 * 1024 * 1024;

let pyodideReadyPromise = null;

async function getPyodide() {
  if (!pyodideReadyPromise) {
    pyodideReadyPromise = (async () => {
      try {
        importScripts(PYODIDE_SCRIPT_URL);
      } catch (error) {
        throw new Error(
          `Could not download Pyodide from ${PYODIDE_SCRIPT_URL}. Check your connection or CDN access. ${error?.message || error}`
        );
      }
      if (typeof self.loadPyodide !== "function") {
        throw new Error("Pyodide loaded without exposing loadPyodide(). Check the CDN response.");
      }
      try {
        return await self.loadPyodide({ indexURL: PYODIDE_INDEX_URL });
      } catch (error) {
        throw new Error(`Pyodide initialization failed: ${error?.stack || error?.message || error}`);
      }
    })();
  }
  return pyodideReadyPromise;
}

function safeFileName(value) {
  const name = String(value || "").replace(/\\/g, "/").split("/").pop();
  if (!name || name === "." || name === ".." || !/^[a-zA-Z0-9._-]{1,120}$/.test(name)) {
    throw new Error(`Unsafe or unsupported companion filename: ${String(value)}`);
  }
  return name;
}

self.addEventListener("message", async (event) => {
  const { code, requestId, entryFileName, files = [] } = event.data || {};
  if (!requestId) return;

  try {
    self.postMessage({ requestId, type: "status", message: "Loading Python runtime…" });
    const pyodide = await getPyodide();
    const source = String(code ?? "");
    const entryName = safeFileName(entryFileName || "uploaded_project.py");
    if (!Array.isArray(files) || files.length > MAX_FILES) {
      throw new Error(`A Python project may contain at most ${MAX_FILES} companion files.`);
    }

    const companions = [];
    let totalBytes = 0;
    for (const item of files) {
      const name = safeFileName(item?.name);
      if (name === entryName) continue;
      const content = String(item?.content ?? "");
      totalBytes += new TextEncoder().encode(content).byteLength;
      if (totalBytes > MAX_TOTAL_BYTES) {
        throw new Error("Supporting files exceed the 15 MB browser-runner limit.");
      }
      companions.push({ name, content });
    }

    self.postMessage({ requestId, type: "status", message: "Preparing project files and Python packages…" });
    const pythonSources = [{ name: entryName, content: source }, ...companions];
    for (const item of pythonSources) {
      if (item.name.toLowerCase().endsWith(".py")) {
        try {
          await pyodide.loadPackagesFromImports(item.content);
        } catch (error) {
          throw new Error(
            `Could not load imports used by ${item.name}. The package may not be available in Pyodide. ${error?.stack || error?.message || error}`
          );
        }
      }
    }

    pyodide.FS.mkdirTree(PROJECT_DIR);
    // Clear files from the previous run so imports/data cannot leak between projects.
    for (const name of pyodide.FS.readdir(PROJECT_DIR)) {
      if (name === "." || name === "..") continue;
      const stalePath = `${PROJECT_DIR}/${name}`;
      try {
        pyodide.FS.unlink(stalePath);
      } catch (_) {
        try { pyodide.FS.rmdir(stalePath); } catch (_) {}
      }
    }
    pyodide.FS.chdir(PROJECT_DIR);
    for (const item of companions) {
      pyodide.FS.writeFile(`${PROJECT_DIR}/${item.name}`, item.content, { encoding: "utf8" });
    }
    pyodide.FS.writeFile(`${PROJECT_DIR}/${entryName}`, source, { encoding: "utf8" });

    pyodide.globals.set("__portfolio_entry_name", entryName);
    const result = await pyodide.runPythonAsync(`
import sys, os, io, traceback, json, base64, runpy
_output = io.StringIO()
_old_stdout, _old_stderr = sys.stdout, sys.stderr
sys.stdout = _output
sys.stderr = _output
_project_dir = ${JSON.stringify(PROJECT_DIR)}
_entry_path = os.path.join(_project_dir, __portfolio_entry_name)
if _project_dir not in sys.path:
    sys.path.insert(0, _project_dir)
os.chdir(_project_dir)

try:
    try:
        import matplotlib
        matplotlib.use("Agg")
    except ModuleNotFoundError:
        pass
    runpy.run_path(_entry_path, run_name="__main__")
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
