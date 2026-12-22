import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface CropIconProps extends AnimatedIconProps {}

export function CropIcon(props: CropIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="crop"
            markup={"<path class=\"crn\" style=\"--x:2.5px;--y:2.5px\" d=\"M4 9V5a1 1 0 0 1 1-1h4\"/><path class=\"crn\" style=\"--x:-2.5px;--y:2.5px\" d=\"M15 4h4a1 1 0 0 1 1 1v4\"/><path class=\"crn\" style=\"--x:-2.5px;--y:-2.5px\" d=\"M20 15v4a1 1 0 0 1-1 1h-4\"/><path class=\"crn\" style=\"--x:2.5px;--y:-2.5px\" d=\"M9 20H5a1 1 0 0 1-1-1v-4\"/><rect class=\"crr ac\" style=\"stroke-width:1\" x=\"8.5\" y=\"8.5\" width=\"7\" height=\"7\" rx=\"1.5\"/>"}
        />
    );
}
