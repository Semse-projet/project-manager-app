import { TAB_ICONS } from "./tabIcons";
import { readFileSync } from "fs";
import { join } from "path";

it("uses the filled glyph on the focused tab and the outline otherwise, with the navigator's colour", () => {
  const focused = TAB_ICONS.timer({ focused: true, color: "#2563eb", size: 24 });
  const idle = TAB_ICONS.timer({ focused: false, color: "#8e8e93", size: 24 });
  expect(focused.props).toEqual(expect.objectContaining({ name: "time", color: "#2563eb", size: 24 }));
  expect(idle.props).toEqual(expect.objectContaining({ name: "time-outline", color: "#8e8e93" }));
});

it("every tab of every role sets a tabBarIcon (no placeholder triangles)", () => {
  for (const file of ["WorkerTabNavigator.tsx", "ClientTabNavigator.tsx", "AdminTabNavigator.tsx"]) {
    const source = readFileSync(join(__dirname, file), "utf8");
    const screens = source.match(/<Tab\.Screen /g) ?? [];
    const withIcon = source.match(/<Tab\.Screen [^>]*tabBarIcon: TAB_ICONS\./g) ?? [];
    expect(screens.length).toBeGreaterThan(0);
    expect(withIcon.length).toBe(screens.length);
  }
});
