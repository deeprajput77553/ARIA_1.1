import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface VisionIconProps extends AnimatedIconProps {}

export function VisionIcon(props: VisionIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="vision"
            markup={"<path d=\"M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z\"/><g class=\"vs-p\"><circle cx=\"12\" cy=\"12\" r=\"3\"/><circle class=\"fa\" cx=\"12\" cy=\"12\" r=\"1\"/></g><path class=\"vs-s ac\" d=\"M12 1.5V3M5 3.5l1 1.2M19 3.5l-1 1.2\"/>"}
        />
    );
}
