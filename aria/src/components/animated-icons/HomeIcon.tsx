import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface HomeIconProps extends AnimatedIconProps {}

export function HomeIcon(props: HomeIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="home"
            markup={"<path class=\"h-roof dr\" pathLength=\"1\" d=\"M3 11.5 12 4l9 7.5\"/><path class=\"h-bd dr\" pathLength=\"1\" d=\"M5.5 10v10h13V10\"/><path d=\"M17 8v-3\"/><circle class=\"h-sm fa\" cx=\"17\" cy=\"3.4\" r=\".9\"/><path class=\"h-door ac\" d=\"M10 20v-5h4v5\"/>"}
        />
    );
}
