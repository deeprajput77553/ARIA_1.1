import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface BranchIconProps extends AnimatedIconProps {}

export function BranchIcon(props: BranchIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="branch"
            markup={"<circle cx=\"6\" cy=\"5\" r=\"2\"/><circle cx=\"6\" cy=\"19\" r=\"2\"/><circle class=\"gb-n\" cx=\"18\" cy=\"8\" r=\"2\"/><path d=\"M6 7v10\"/><path class=\"gb-p dr ac\" pathLength=\"1\" d=\"M18 10c0 5-12 3-12 7\"/><path class=\"gb-c\" pathLength=\"1\" d=\"M18 10c0 5-12 3-12 7\"/>"}
        />
    );
}
