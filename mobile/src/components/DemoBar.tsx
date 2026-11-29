import { useState } from "react";
import { View } from "react-native";
import { Card, Chip, Kicker, Row, Segmented, T } from "@/components/ui";
import { demo } from "@/lib/offline/demo";
import { useNet } from "@/lib/offline/net";
import { C } from "@/lib/theme";

/** Presenter controls for demo mode: jump between storm stages, change speed, restart. */
export default function DemoBar() {
  const net = useNet();
  const [speed, setSpeed] = useState<"1" | "2" | "4">("1");
  const [paused, setPaused] = useState(false);
  if (!net.demo) return null;

  const stage = (s: Parameters<typeof demo.jump>[0]) => () => {
    setPaused(false);
    demo.setPaused(false);
    demo.jump(s);
  };

  return (
    <Card style={{ gap: 10, borderColor: "#5a4a12" }}>
      <Row style={{ justifyContent: "space-between" }}>
        <Kicker color={C.bolt}>Demo controls · ಡೆಮೋ</Kicker>
        <T size={11} color={C.faint}>
          jump to a stage
        </T>
      </Row>
      <Row style={{ flexWrap: "wrap" }}>
        <Chip label="Watch" onPress={stage("watch")} />
        <Chip label="Warning" tone="warn" onPress={stage("warning")} />
        <Chip label="Danger" tone="bad" onPress={stage("danger")} />
        <Chip label="All clear" tone="good" onPress={stage("all_clear")} />
        <Chip label="↺ Restart" onPress={() => (setPaused(false), demo.setPaused(false), demo.restart())} />
      </Row>
      <Row>
        <View style={{ width: 150 }}>
          <Segmented
            options={[
              { key: "1", label: "×1" },
              { key: "2", label: "×2" },
              { key: "4", label: "×4" },
            ]}
            value={speed}
            onChange={(v) => {
              setSpeed(v);
              demo.setSpeed(Number(v));
            }}
          />
        </View>
        <Chip
          label={paused ? "▶ Resume" : "❚❚ Pause"}
          active={paused}
          onPress={() => {
            demo.setPaused(!paused);
            setPaused(!paused);
          }}
        />
      </Row>
    </Card>
  );
}
