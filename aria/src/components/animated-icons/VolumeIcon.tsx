import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface VolumeIconProps extends AnimatedIconProps {}

export function VolumeIcon(props: VolumeIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="volume"
            markup={"<path class=\"vs\" d=\"M4 9.5h3l4-3.5v12l-4-3.5H4z\"/><path class=\"vw ac\" d=\"M14.5 9.5a3.5 3.5 0 0 1 0 5\"/><path class=\"vw ac\" style=\"--d:.2s\" d=\"M17.5 7a7 7 0 0 1 0 10\"/>"}
        />
    );
}
