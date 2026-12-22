import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface DelegateIconProps extends AnimatedIconProps {}

export function DelegateIcon(props: DelegateIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="delegate"
            markup={"<circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M12 5.5V9M7 15.5l2.6-1.7M17 15.5l-2.6-1.7\"/><circle class=\"x5-s fa\" style=\"--x:0px;--y:5.5px\" cx=\"12\" cy=\"3.5\" r=\"1.8\"/><circle class=\"x5-s fa\" style=\"--x:4.4px;--y:-2.7px;--d:.15s\" cx=\"4.6\" cy=\"16.5\" r=\"1.8\"/><circle class=\"x5-s fa\" style=\"--x:-4.4px;--y:-2.7px;--d:.3s\" cx=\"19.4\" cy=\"16.5\" r=\"1.8\"/>"}
        />
    );
}
