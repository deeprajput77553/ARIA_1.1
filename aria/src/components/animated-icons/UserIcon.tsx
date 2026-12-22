import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface UserIconProps extends AnimatedIconProps {}

export function UserIcon(props: UserIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="user"
            markup={"<circle class=\"u-h\" cx=\"12\" cy=\"8\" r=\"4\"/><path class=\"u-b dr\" pathLength=\"1\" d=\"M4 21a8 8 0 0 1 16 0\"/>"}
        />
    );
}
