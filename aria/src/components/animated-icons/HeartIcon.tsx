import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface HeartIconProps extends AnimatedIconProps {}

export function HeartIcon(props: HeartIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="heart"
            markup={"<path class=\"ht dr\" pathLength=\"1\" d=\"M12 20S4.5 15.4 3 10.8A4.8 4.8 0 0 1 12 7.5a4.8 4.8 0 0 1 9 3.3C19.5 15.4 12 20 12 20z\"/><path class=\"ht-s ac\" d=\"M12 2.5v2.5M5 4.5 6.5 6M19 4.5 17.5 6\"/>"}
        />
    );
}
