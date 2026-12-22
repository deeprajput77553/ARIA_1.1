import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface OrbitIconProps extends AnimatedIconProps {}

export function OrbitIcon(props: OrbitIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="orbit"
            markup={"<path d=\"M21.50 12.00A9.5 3.8 0 1 1 2.50 12.00A9.5 3.8 0 1 1 21.50 12.00z\"/><path d=\"M16.75 20.23A9.5 3.8 60 1 1 7.25 3.77A9.5 3.8 60 1 1 16.75 20.23z\"/><path d=\"M7.25 20.23A9.5 3.8 120 1 1 16.75 3.77A9.5 3.8 120 1 1 7.25 20.23z\"/><circle class=\"ob-w ac\" style=\"stroke-width:1\" cx=\"12\" cy=\"12\" r=\"2\"/><circle class=\"ob-n fa\" cx=\"12\" cy=\"12\" r=\"2\"/><circle class=\"el-a fc\" cx=\"21.50\" cy=\"12.00\" r=\"1.3\"/><circle class=\"el-b fc\" cx=\"16.75\" cy=\"20.23\" r=\"1.3\"/><circle class=\"el-c fc\" cx=\"7.25\" cy=\"20.23\" r=\"1.3\"/>"}
        />
    );
}
