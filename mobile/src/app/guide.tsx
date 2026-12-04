import { router } from "expo-router";
import { Linking, View } from "react-native";
import Icon from "@/components/Icon";
import { Btn, Card, Kicker, Row, Screen, T } from "@/components/ui";
import { C } from "@/lib/theme";

const SECTIONS: { icon: "storm" | "building" | "alert" | "users" | "help"; color: string; title: string; titleKn: string; kn: string; en: string }[] = [
  {
    icon: "storm",
    color: C.watch,
    title: "The 30-30 rule",
    titleKn: "30-30 ನಿಯಮ",
    kn: "ಮಿಂಚು ಕಂಡ ನಂತರ ಗುಡುಗು ಕೇಳಲು 30 ಸೆಕೆಂಡ್‌ಗಿಂತ ಕಡಿಮೆ ಇದ್ದರೆ ತಕ್ಷಣ ಕಟ್ಟಡದ ಒಳಗೆ ಹೋಗಿ. ಕೊನೆಯ ಗುಡುಗಿನ ನಂತರ 30 ನಿಮಿಷ ಒಳಗೇ ಇರಿ.",
    en: "If you count fewer than 30 seconds between the flash and the thunder, go inside now. Stay inside for 30 minutes after the last thunder.",
  },
  {
    icon: "building",
    color: C.good,
    title: "Where to go",
    titleKn: "ಎಲ್ಲಿಗೆ ಹೋಗಬೇಕು",
    kn: "ಪಕ್ಕಾ (ಕಾಂಕ್ರೀಟ್ ಅಥವಾ ಇಟ್ಟಿಗೆ) ಕಟ್ಟಡ: ಶಾಲೆ, ಆಸ್ಪತ್ರೆ, ಪಂಚಾಯತ್ ಕಚೇರಿ, ಮನೆ. ಮುಚ್ಚಿದ ಲೋಹದ ಛಾವಣಿಯ ವಾಹನವೂ ಸುರಕ್ಷಿತ.",
    en: "A pucca (concrete or brick) building: school, health centre, panchayat office or a home. A vehicle with a closed metal roof is also safe.",
  },
  {
    icon: "alert",
    color: C.danger,
    title: "Stay away from",
    titleKn: "ದೂರವಿರಿ",
    kn: "ಒಂಟಿ ಮರ, ತೆರೆದ ಹೊಲ, ಬೆಟ್ಟದ ಮೇಲ್ಭಾಗ, ಕೊಳ ಮತ್ತು ನದಿ, ತಗಡಿನ ಶೆಡ್, ಹುಲ್ಲಿನ ಬಣವೆ, ವಿದ್ಯುತ್ ಕಂಬ. ಕಬ್ಬಿಣದ ಉಪಕರಣ ಮತ್ತು ಕೊಡೆ ಹಿಡಿಯಬೇಡಿ.",
    en: "Lone trees, open fields, hilltops, ponds and rivers, tin sheds, haystacks and electric poles. Do not hold iron tools or an umbrella.",
  },
  {
    icon: "users",
    color: C.s1,
    title: "No building nearby?",
    titleKn: "ಕಟ್ಟಡ ಹತ್ತಿರ ಇಲ್ಲವೇ?",
    kn: "ಕಾಲುಗಳನ್ನು ಜೋಡಿಸಿ ಕುಕ್ಕರಗಾಲಿನಲ್ಲಿ ಕುಳಿತು, ತಲೆ ಬಗ್ಗಿಸಿ, ಕಿವಿ ಮುಚ್ಚಿಕೊಳ್ಳಿ. ನೆಲದ ಮೇಲೆ ಮಲಗಬೇಡಿ. ಗುಂಪಿನಲ್ಲಿದ್ದರೆ ಕೆಲವು ಹೆಜ್ಜೆ ಅಂತರದಲ್ಲಿ ಹರಡಿ ಕುಳಿತುಕೊಳ್ಳಿ.",
    en: "Crouch low on the balls of your feet with your feet together, head tucked, hands over your ears. Do not lie flat. If you are in a group, spread out a few steps apart.",
  },
  {
    icon: "help",
    color: C.s2,
    title: "If someone is struck",
    titleKn: "ಯಾರಿಗಾದರೂ ಸಿಡಿಲು ಬಡಿದರೆ",
    kn: "ಸಿಡಿಲು ಬಡಿದವರನ್ನು ಮುಟ್ಟುವುದು ಸುರಕ್ಷಿತ. ಅವರನ್ನು ಸುರಕ್ಷಿತ ಜಾಗಕ್ಕೆ ಸರಿಸಿ. ಉಸಿರಾಡದಿದ್ದರೆ ಎದೆಯ ಮಧ್ಯದಲ್ಲಿ ಜೋರಾಗಿ, ವೇಗವಾಗಿ ಒತ್ತಿ (CPR) ಮತ್ತು ತಕ್ಷಣ 108 ಗೆ ಕರೆ ಮಾಡಿ.",
    en: "A person struck by lightning carries no charge, so it is safe to touch them. Move them to shelter. If they are not breathing, give CPR (push hard and fast in the centre of the chest, about two pushes a second) and call 108 at once.",
  },
];

/** Static safety guide: saved in the app, so it works with no internet. */
export default function Guide() {
  return (
    <Screen banner={false}>
      <Row style={{ justifyContent: "space-between" }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <T size={22} weight="800">
            Lightning safety
          </T>
          <T kn size={16} color={C.muted}>
            ಮಿಂಚು ಸುರಕ್ಷತೆ
          </T>
        </View>
        <Btn size="sm" variant="ghost" title="Done" onPress={() => router.back()} />
      </Row>
      <T size={12} color={C.faint}>
        Saved in the app. Works with no internet.
      </T>

      <Row>
        <Btn style={{ flex: 1 }} variant="danger" title="Call 108" sub="Ambulance" icon={<Icon name="phone" size={16} color="#fff" />} onPress={() => Linking.openURL("tel:108")} />
        <Btn style={{ flex: 1 }} variant="solid" title="Call 112" sub="Emergency" icon={<Icon name="phone" size={16} />} onPress={() => Linking.openURL("tel:112")} />
      </Row>

      <Btn variant="primary" title="Ask Minchu a question · ಮಿಂಚುವನ್ನು ಕೇಳಿ" icon={<Icon name="mic" size={18} color={C.boltInk} />} onPress={() => router.replace("/ask")} />

      {SECTIONS.map((s) => (
        <Card key={s.title} style={{ gap: 8, borderLeftColor: s.color, borderLeftWidth: 3 }}>
          <Row>
            <Icon name={s.icon} color={s.color} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Kicker color={s.color}>{s.title}</Kicker>
              <T kn weight="800" size={17}>
                {s.titleKn}
              </T>
            </View>
          </Row>
          <T kn size={15.5} style={{ lineHeight: 26 }}>
            {s.kn}
          </T>
          <T size={13} color={C.muted}>
            {s.en}
          </T>
        </Card>
      ))}
    </Screen>
  );
}
