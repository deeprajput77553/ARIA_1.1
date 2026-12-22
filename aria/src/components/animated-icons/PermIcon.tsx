import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface PermIconProps extends AnimatedIconProps {}

export function PermIcon(props: PermIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="perm"
            markup={"<rect x=\"3\" y=\"7\" width=\"18\" height=\"10\" rx=\"5\"/><rect class=\"pm-f fa\" style=\"opacity:.3\" x=\"3\" y=\"7\" width=\"18\" height=\"10\" rx=\"5\"/><circle class=\"pm-k fa\" cx=\"8\" cy=\"12\" r=\"2.5\"/>"}
        />
    );
}
