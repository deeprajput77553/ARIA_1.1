import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface WandIconProps extends AnimatedIconProps {}

export function WandIcon(props: WandIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="wand"
            markup={"<path class=\"wd\" style=\"stroke-width:3\" d=\"M4 20 14 10\"/><path class=\"wp ac\" d=\"M17 3v4M15 5h4\"/><path class=\"wp ac\" style=\"--d:.25s\" d=\"M20.5 11v3M19 12.5h3\"/><path class=\"wp ac\" style=\"--d:.5s\" d=\"M9 3v2.5M7.75 4.25h2.5\"/>"}
        />
    );
}
