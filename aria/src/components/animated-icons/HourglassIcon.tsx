import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface HourglassIconProps extends AnimatedIconProps {}

export function HourglassIcon(props: HourglassIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="hourglass"
            markup={"<g class=\"hgg\"><path d=\"M6.5 3h11M6.5 21h11\"/><path d=\"M8 3v3.2c0 1.5.8 2.9 2 3.8L12 12l-2 2c-1.2.9-2 2.3-2 3.8V21M16 3v3.2c0 1.5-.8 2.9-2 3.8L12 12l2 2c1.2.9 2 2.3 2 3.8V21\"/><path class=\"hgt fa\" d=\"M9.2 6.5h5.6L12 10.6z\"/><path class=\"hgb fa\" d=\"M9 20h6l-3-4.3z\"/><path class=\"hgs ac\" d=\"M12 11v4.5\"/></g>"}
        />
    );
}
