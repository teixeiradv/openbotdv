import { Typography } from "heroui-native";
import { View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useCSSVariable } from "uniwind";
import { useText } from "@/shared/lib/text";
import { typeScale } from "@/shared/lib/type-scale";

const STAR =
  "M12 2.5c.9 0 1.3.8 1.6 1.9.8 3.1 2.9 5.2 6 6 1.1.3 1.9.7 1.9 1.6s-.8 1.3-1.9 1.6c-3.1.8-5.2 2.9-6 6-.3 1.1-.7 1.9-1.6 1.9s-1.3-.8-1.6-1.9c-.8-3.1-2.9-5.2-6-6C3.3 13.3 2.5 12.9 2.5 12s.8-1.3 1.9-1.6c3.1-.8 5.2-2.9 6-6 .3-1.1.7-1.9 1.6-1.9Z";

export function MediaPriceBadge({ price }: { price: number }) {
  const { t, format } = useText();
  const fill = String(useCSSVariable("--openbot-credit-star-fill"));
  const label = t("mobile.workflow.media.credits", { count: price, amount: format.number(price) });
  return (
    <View
      accessible
      accessibilityLabel={t("mobile.workflow.media.badge", { credits: label })}
      className="flex-row items-center gap-1 self-start rounded-full bg-control px-2 py-0.5"
    >
      <Svg width={12} height={12} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
        <Path d={STAR} fill={fill} />
      </Svg>
      <Typography.Paragraph className="text-grouped-secondary" style={typeScale.small}>
        {label}
      </Typography.Paragraph>
    </View>
  );
}
