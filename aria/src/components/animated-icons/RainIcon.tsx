import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface RainIconProps extends AnimatedIconProps {}

export function RainIcon(props: RainIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="rain"
            markup={"<path class=\"rnc\" d=\"M7 15a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 7.5a3.8 3.8 0 0 1 0 7.5z\"/><path class=\"rnd ac\" d=\"M8 17.5v2.5\"/><path class=\"rnd ac\" style=\"--d:.3s\" d=\"M12 17.5v3.5\"/><path class=\"rnd ac\" style=\"--d:.6s\" d=\"M16 17.5v2.5\"/>"}
        />
    );
}
