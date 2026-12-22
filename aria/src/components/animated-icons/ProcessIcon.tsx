import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface ProcessIconProps extends AnimatedIconProps {}

export function ProcessIcon(props: ProcessIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="process"
            markup={"<g class=\"hx-g\"><path d=\"M2 12C5 3.5 8.5 3.5 12 12S19 20.5 22 12\"/><path class=\"ac\" d=\"M2 12C5 20.5 8.5 20.5 12 12S19 3.5 22 12\"/><path class=\"hx-p ac\" pathLength=\"1\" d=\"M2 12C5 3.5 8.5 3.5 12 12S19 20.5 22 12\"/><path class=\"hx-p\" style=\"--d:.5s\" pathLength=\"1\" d=\"M2 12C5 20.5 8.5 20.5 12 12S19 3.5 22 12\"/></g><circle class=\"hx-n fa\" cx=\"12\" cy=\"12\" r=\"1.7\"/>"}
        />
    );
}
