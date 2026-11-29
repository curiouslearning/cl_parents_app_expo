// template
import { Link, Stack } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { t } from "@/lib/i18n";

export default function NotFoundScreen() {
  return (
    <>
      <Stack.Screen options={{ title: t("notfound.title") }} />
      <View style={styles.container}>
        <Text style={styles.title}>{t("notfound.title")}</Text>

        <Link href="/" style={styles.link}>
          <Text style={styles.linkText}>{t("notfound.link")}</Text>
        </Link>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  title: {
    fontSize: 20,
    fontWeight: "bold",
  },
  link: {
    marginTop: 15,
    paddingVertical: 15,
  },
  linkText: {
    fontSize: 14,
    color: "#AA0050",
  },
});
