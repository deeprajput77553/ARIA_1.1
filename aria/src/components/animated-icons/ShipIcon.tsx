import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface ShipIconProps extends AnimatedIconProps {}

export function ShipIcon(props: ShipIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="ship"
            markup={"<g class=\"tk-g\"><path d=\"M2.5 6.5h11v10h-11z\"/><path d=\"M13.5 9.5h4l3 3.5v3.5h-7z\"/><circle cx=\"7\" cy=\"17.5\" r=\"1.8\"/><circle cx=\"17\" cy=\"17.5\" r=\"1.8\"/><path class=\"tk-s ac\" d=\"M1 9.5h-2.5M1 12.5h-3.5\"/></g>"}
        />
    );
}
