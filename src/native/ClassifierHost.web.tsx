import { useEffect } from "react";
import { prepareClassifier } from "../lib/onDeviceModel/classify.web";

/** On the web the classifier runs in the page itself, so this only downloads it early. */
export function ClassifierHost() {
  useEffect(() => {
    prepareClassifier().catch((error) => console.warn("Classifier download failed, will retry:", error));
  }, []);
  return null;
}
