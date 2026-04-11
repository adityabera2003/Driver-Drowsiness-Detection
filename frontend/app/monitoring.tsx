import { Href, Redirect } from "expo-router";

const monitorRoute = "/(tabs)/monitor" as Href;

export default function MonitoringRedirect() {
  return <Redirect href={monitorRoute} />;
}
