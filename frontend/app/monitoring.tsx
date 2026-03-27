import { Href, Redirect } from "expo-router";

const monitorRoute = "/monitor" as Href;

export default function MonitoringRedirect() {
  return <Redirect href={monitorRoute} />;
}
