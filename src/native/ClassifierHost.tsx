import { useEffect, useMemo, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { connectPage, receiveAnswer } from "../lib/onDeviceModel/classify";
import { buildClassifierPage } from "../lib/onDeviceModel/page";

/**
 * An invisible web page that runs the trash classifier on the phone. Browsers
 * compile JavaScript to machine code and the app's own engine does not, which
 * makes this many times faster. It loads nothing from the internet.
 */
export function ClassifierHost() {
  const webView = useRef<WebView>(null);
  const source = useMemo(() => ({ html: buildClassifierPage() }), []);

  useEffect(() => () => connectPage(null), []);

  const onMessage = ({ nativeEvent }: WebViewMessageEvent) => {
    const message = JSON.parse(nativeEvent.data);
    if (message.ready) connectPage((script) => webView.current?.injectJavaScript(script));
    else receiveAnswer(message);
  };

  const restart = () => {
    connectPage(null);
    webView.current?.reload();
  };

  return (
    <View style={styles.hidden} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <WebView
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
