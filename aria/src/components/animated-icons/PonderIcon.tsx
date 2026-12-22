import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface PonderIconProps extends AnimatedIconProps {}

export function PonderIcon(props: PonderIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="ponder"
            markup={"<path class=\"ts-c\" d=\"M8.5 15.5a3.5 3.5 0 0 1-.4-7A5 5 0 0 1 17.6 7.4a3.7 3.7 0 0 1 .4 8.1z\"/><circle class=\"ts-d fc\" cx=\"9.5\" cy=\"11.8\" r=\"1\"/><circle class=\"ts-d fc\" style=\"--d:.12s\" cx=\"13\" cy=\"11.8\" r=\"1\"/><circle class=\"ts-d fa\" style=\"--d:.24s\" cx=\"16.3\" cy=\"11.8\" r=\"1\"/><circle class=\"ts-b\" style=\"--d:.2s\" cx=\"6.5\" cy=\"19\" r=\"1.4\"/><circle class=\"ts-b\" cx=\"3.8\" cy=\"21.4\" r=\".8\"/><path class=\"ts-s ac\" d=\"M20 2v3.5M18.25 3.75h3.5\"/>"}
        />
    );
}
