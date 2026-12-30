"use client";

import dynamic from "next/dynamic";
import * as echarts from "echarts/core";
import { BarChart, PieChart } from "echarts/charts";
import {
  GridComponent,
  LegendComponent,
  TooltipComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type { EChartsOption } from "echarts";

echarts.use([
  BarChart,
  PieChart,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  CanvasRenderer,
]);

const ReactEChartsCore = dynamic(() => import("echarts-for-react/lib/core"), {
  ssr: false,
});

interface EChartProps {
  option: EChartsOption;
  height?: number;
}

const DEFAULT_PALETTE = [
  "#3E72BE",
  "#86AEDB",
  "#A9C8E8",
  "#5B8AC9",
  "#2E7D5B",
  "#EFCB78",
  "#C4463E",
];

export default function EChart({ option, height = 220 }: EChartProps) {
  const mergedOption: EChartsOption = {
    color: DEFAULT_PALETTE,
    textStyle: { color: "#5B7496" },
    tooltip: {
      backgroundColor: "#FFFFFF",
      borderColor: "#E1EAF6",
      borderWidth: 1,
      textStyle: { color: "#2C3E50", fontSize: 12 },
      extraCssText: "box-shadow: 0 6px 18px -10px rgba(43,82,127,0.22); border-radius: 10px;",
    },
    ...option,
  };

  return (
    <ReactEChartsCore
      echarts={echarts}
      option={mergedOption}
      style={{ height }}
      notMerge
    />
  );
}
