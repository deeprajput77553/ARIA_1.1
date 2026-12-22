import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface PenIconProps extends AnimatedIconProps {}

export function PenIcon(props: PenIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="pen"
            markup={"<g class=\"peg\"><path d=\"M15 5l4 4L8 20H4v-4z\"/><path d=\"M13 7l4 4\"/></g><path class=\"pel ac dr\" pathLength=\"1\" d=\"M4.5 22c2-2.5 3.5 2.5 5.5 0s3.5 2.5 5.5 0 3-1.2 3.5 0\"/>"}
        />
    );
}
