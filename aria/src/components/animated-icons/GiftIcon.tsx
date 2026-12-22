import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface GiftIconProps extends AnimatedIconProps {}

export function GiftIcon(props: GiftIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="gift"
            markup={"<rect x=\"4\" y=\"11\" width=\"16\" height=\"9\" rx=\"2\"/><path class=\"gfl\" d=\"M3 8h18v3H3z\"/><path class=\"ac\" d=\"M12 8v12\"/><path class=\"gfl ac\" d=\"M12 8c-3.5 0-4-3.2-2.2-3.7S12 6 12 8c0-2 .8-4.2 2.2-3.7S15.5 8 12 8z\"/><circle class=\"gfc fa\" cx=\"5.5\" cy=\"5\" r=\".9\"/><circle class=\"gfc fc\" style=\"--d:.1s\" cx=\"18.5\" cy=\"3.5\" r=\".9\"/><circle class=\"gfc fa\" style=\"--d:.2s\" cx=\"21\" cy=\"7\" r=\".8\"/>"}
        />
    );
}
