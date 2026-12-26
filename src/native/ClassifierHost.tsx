import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { connectPage, receiveAnswer } from "../lib/onDeviceModel/classify";
import { buildClassifierPage } from "../lib/onDeviceModel/page";

/** Stops a phone that is out of memory from loading the page forever. */
const MAX_FAILED_LOADS = 3;

/**
 * An invisible web page that runs the trash classifier on the phone. Browsers
 * compile JavaScript to machine code and the app's own engine does not, which
 * makes this many times faster. It loads nothing from the internet.
 */
export function ClassifierHost() {
  const webView = useRef<WebView>(null);
  const [pageNumber, setPageNumber] = useState(0);
  const failedLoads = useRef(0);
  const source = useMemo(() => ({ html: buildClassifierPage() }), []);

  useEffect(() => () => connectPage(null), []);

  const onMessage = ({ nativeEvent }: WebViewMessageEvent) => {
    const message = JSON.parse(nativeEvent.data);
    if (message.ready) {
      failedLoads.current = 0;
      connectPage((script) => webView.current?.injectJavaScript(script));
    } else {
      receiveAnswer(message);
    }
  };

  // A new WebView, because reload() gives an empty page on iOS and Android can't reuse a dead one.
  const restart = () => {
    connectPage(null);
    failedLoads.current += 1;
    if (failedLoads.current <= MAX_FAILED_LOADS) setPageNumber((number) => number + 1);
  };

  return (
    <View style={styles.hidden} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <WebView
        key={pageNumber}
        ref={webView}
        source={source}
        originWhitelist={["*"]}
        onMessage={onMessage}
        // The system may stop the page to free memory while the app is in the background.
        onContentProcessDidTerminate={restart}
        onRenderProcessGone={restart}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: { position: "absolute", width: 1, height: 1, opacity: 0 },
});
