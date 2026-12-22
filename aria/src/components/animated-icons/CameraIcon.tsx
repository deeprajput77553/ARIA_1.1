import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface CameraIconProps extends AnimatedIconProps {}

export function CameraIcon(props: CameraIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="camera"
            markup={"<path d=\"M4 8h3l1.5-2.5h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z\"/><circle class=\"cm-l\" cx=\"12\" cy=\"13\" r=\"3.5\"/><circle class=\"cm-f fa\" cx=\"18\" cy=\"10.5\" r=\".9\"/>"}
        />
    );
}
