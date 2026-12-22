import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface ApprovalIconProps extends AnimatedIconProps {}

export function ApprovalIcon(props: ApprovalIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="approval"
            markup={"<path class=\"x10-l\" d=\"M5.5 4v16\"/><path class=\"x10-r\" d=\"M18.5 4v16\"/><circle class=\"x10-d fa\" cx=\"12\" cy=\"12\" r=\"2.4\"/>"}
        />
    );
}
