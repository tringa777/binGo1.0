import engineSource from "./engineSource.json";
import model from "./model.json";

/** The page ClassifierHost runs: the engine, the model, and a bridge to the app. */
export function buildClassifierPage(): string {
  return `<!DOCTYPE html><html><body><script>
${engineSource}
const answer = (message) => window.ReactNativeWebView.postMessage(JSON.stringify(message));
const classify = createClassifier(${JSON.stringify(model)});
async function classifyPhoto(id, url) {
  try {
    answer({ id, prediction: await classify(await readPixels(url)) });
  } catch (error) {
    answer({ id, error: String(error) });
  }
}
answer({ ready: true });
</script></body></html>`;
}
