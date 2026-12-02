import { Alert, Platform } from "react-native";

export function showAlert(title, message, buttons) {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    if (Array.isArray(buttons) && buttons.length > 1) {
      const actionBtn = buttons.find((b) => b.style !== "cancel") || buttons[buttons.length - 1];
      const confirmed = window.confirm(`${title}\n\n${message}`);
      if (confirmed) {
        actionBtn?.onPress?.();
      }
      return;
    }
    window.alert(message ? `${title}\n\n${message}` : title);
    buttons?.[0]?.onPress?.();
    return;
  }

  Alert.alert(title, message, buttons);
}
