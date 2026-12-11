import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import type { WorkerTabParamList } from "./types";
import { TAB_ICONS } from "./tabIcons";
import TimerScreen from "../screens/TimerScreen";
import BidsScreen from "../screens/worker/BidsScreen";
import WorkerJobsStackNavigator from "./WorkerJobsStackNavigator";
import WorkerMoreStackNavigator from "./WorkerMoreStackNavigator";
import AgroStackNavigator from "./AgroStackNavigator";

const Tab = createBottomTabNavigator<WorkerTabParamList>();

export default function WorkerTabNavigator() {
  return (
    <Tab.Navigator>
      <Tab.Screen name="Timer" component={TimerScreen} options={{ tabBarIcon: TAB_ICONS.timer, title: "SEMSE — Timer" }} />
      {/* headerShown: false on stack tabs below — the nested stack navigators render their own per-screen headers, avoiding a double header bar. */}
      <Tab.Screen name="Jobs" component={WorkerJobsStackNavigator} options={{ tabBarIcon: TAB_ICONS.jobs, title: "Jobs", headerShown: false }} />
      <Tab.Screen name="Bids" component={BidsScreen} options={{ tabBarIcon: TAB_ICONS.bids, title: "Mis propuestas" }} />
      <Tab.Screen name="Agro" component={AgroStackNavigator} options={{ tabBarIcon: TAB_ICONS.agro, title: "Agro", headerShown: false }} />
      <Tab.Screen name="More" component={WorkerMoreStackNavigator} options={{ tabBarIcon: TAB_ICONS.more, title: "Más", headerShown: false }} />
    </Tab.Navigator>
  );
}
