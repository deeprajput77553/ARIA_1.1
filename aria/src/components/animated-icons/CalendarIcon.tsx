import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface CalendarIconProps extends AnimatedIconProps {}

export function CalendarIcon(props: CalendarIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="calendar"
            markup={"<rect x=\"3.5\" y=\"5\" width=\"17\" height=\"15.5\" rx=\"3\"/><path class=\"car\" d=\"M8 3v4M16 3v4\"/><path d=\"M3.5 10h17\"/><rect class=\"cad fa\" x=\"10\" y=\"13\" width=\"4\" height=\"4\" rx=\"1\"/>"}
        />
    );
}
