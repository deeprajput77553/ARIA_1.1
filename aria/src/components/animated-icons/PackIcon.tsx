import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface PackIconProps extends AnimatedIconProps {}

export function PackIcon(props: PackIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="pack"
            markup={"<g class=\"pk-g\"><path d=\"M3.5 8 12 4l8.5 4v9L12 21l-8.5-4z\"/><path d=\"M3.5 8 12 12l8.5-4M12 12v9\"/></g><path class=\"pk-t ac dr\" pathLength=\"1\" style=\"stroke-width:2.4\" d=\"M7.75 6 16.25 10\"/>"}
        />
    );
}
