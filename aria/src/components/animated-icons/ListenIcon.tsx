import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface ListenIconProps extends AnimatedIconProps {}

export function ListenIcon(props: ListenIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="listen"
            markup={"<rect class=\"ls-m\" x=\"9\" y=\"3\" width=\"6\" height=\"11\" rx=\"3\"/><path d=\"M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6\"/><circle class=\"ls-w ac\" style=\"stroke-width:1\" cx=\"12\" cy=\"8.5\" r=\"4\"/><circle class=\"ls-w ac\" style=\"stroke-width:1;--d:.5s\" cx=\"12\" cy=\"8.5\" r=\"4\"/>"}
        />
    );
}
