import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface DiffIconProps extends AnimatedIconProps {}

export function DiffIcon(props: DiffIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="diff"
            markup={"<circle class=\"x9-a\" cx=\"9\" cy=\"12\" r=\"5.5\"/><circle class=\"x9-b\" cx=\"15\" cy=\"12\" r=\"5.5\"/><path class=\"x9-l fa\" d=\"M12 7.4A5.5 5.5 0 0 1 12 16.6A5.5 5.5 0 0 1 12 7.4z\"/>"}
        />
    );
}
