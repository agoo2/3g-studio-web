export default {
  "version": "1.7",
  "presets": [
    {
      "name": "1. 진동저감량",
      "file": "vibration.json"
    },
    {
      "name": "2. 삽입손실",
      "file": "insertion-loss.json"
    }
  ],
  "designMenu": [
    [
      "내 PC에서 찾기",
      "저장한 디자인 파일(.json)을 선택합니다."
    ],
    [
      "형식 불러오기",
      "3G Studio에 등록된 형식에서 선택합니다."
    ]
  ],
  "demo": [
    [
      "월",
      "서울",
      "부산",
      "대전"
    ],
    [
      1,
      42,
      28,
      18
    ],
    [
      2,
      52,
      36,
      25
    ],
    [
      3,
      49,
      44,
      21
    ],
    [
      4,
      67,
      39,
      32
    ],
    [
      5,
      63,
      51,
      29
    ],
    [
      6,
      78,
      55,
      42
    ],
    [
      7,
      84,
      64,
      39
    ],
    [
      8,
      75,
      59,
      47
    ],
    [
      9,
      82,
      68,
      53
    ],
    [
      10,
      96,
      72,
      48
    ],
    [
      11,
      90,
      79,
      56
    ],
    [
      12,
      108,
      86,
      63
    ]
  ],
  "defaults": {
    "kind": "꺾은선",
    "theme": "모던",
    "palette": "오션",
    "font": "맑은 고딕",
    "size": 12,
    "title": "그래프 제목",
    "show_title": true,
    "show_x": false,
    "show_y": false,
    "xtitle": "X축 제목",
    "ytitle": "Y축 제목",
    "y2title": "보조 Y축 제목",
    "legend": true,
    "position": "위",
    "labels": false,
    "gridx": false,
    "gridy": true,
    "gridstyle": "실선",
    "rotate": 0,
    "xticks": "자동 생성",
    "xlogticks": "원본 데이터",
    "xcustom": "",
    "xformat": "일반 숫자",
    "xdensity": "자동",
    "xevery": 2,
    "xautoangle": true,
    "xgrid": "표시 눈금",
    "logx": false,
    "logy": false,
    "xmin": "",
    "xmax": "",
    "xstep": "",
    "ymin": "",
    "ymax": "",
    "ystep": "",
    "lw": 2.6,
    "marker": "원",
    "trend": "없음",
    "degree": 2,
    "equation": true,
    "error": "없음",
    "errval": 1.0,
    "bg": "#FFFFFF",
    "fg": "#172842",
    "gridcolor": "#DBE3EF",
    "width": 25.4,
    "height": 13.97,
    "unit": "cm",
    "dpi": 300,
    "transparent": false,
    "rows": false,
    "header": true,
    "x": 0,
    "exclude": [],
    "options": {}
  },
  "icons": {
    "new": "<path d=\"M5 3h9l5 5v13H5zM14 3v5h5m-7 3v7m-3.5-3.5h7\"/>",
    "folder": "<path d=\"M3 18V5q0-1 1-1h5l3 3h7q1 0 1 1v2M3 19l3-8h16l-3 9H3z\"/>",
    "paste": "<rect x=\"5\" y=\"5\" width=\"14\" height=\"16\" rx=\"2\"/><rect x=\"9\" y=\"3\" width=\"6\" height=\"4\" rx=\"1\" fill=\"white\"/><path d=\"M9 12h6M9 16h5\"/>",
    "sheet": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M4 10h16M4 15h16M10 10v9\"/>",
    "download": "<path d=\"M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5\"/>",
    "undo": "<path d=\"M9 5 3 11l6 6M4 11h10q7 0 7 8\"/>",
    "redo": "<path d=\"M15 5l6 6-6 6m5-6H10q-7 0-7 8\"/>",
    "chart": "<path d=\"M3 3v17h18M7 15l4-5 4 2 6-8\"/>",
    "sliders": "<path d=\"M3 7h5m4 0h9M3 17h10m4 0h4\"/><circle cx=\"10\" cy=\"7\" r=\"2.4\"/><circle cx=\"15\" cy=\"17\" r=\"2.4\"/>",
    "expand": "<path d=\"M3 9V4h6M15 4h6v5m0 6v5h-6m-6 0H3v-5\"/>",
    "shrink": "<path d=\"M9 4v5H3m18 0h-6V4M3 15h6v5m6 0v-5h6\"/>",
    "more": "<path d=\"M4 7h16M4 12h16M4 17h16\"/>",
    "palette": "<path d=\"M12 21a9 9 0 1 1 9-9q0 4-4 4h-3q-2 0-1 3t-1 2Z\"/><circle cx=\"8\" cy=\"9\" r=\"1\"/><circle cx=\"13\" cy=\"7\" r=\"1\"/><circle cx=\"17\" cy=\"11\" r=\"1\"/><circle cx=\"7\" cy=\"14\" r=\"1\"/>",
    "꺾은선": "<path stroke=\"#10AC96\" d=\"m2 19 7-6 6 3 7-6\"/><path stroke=\"#306BE6\" stroke-width=\"2.3\" d=\"m2 13 7-8 6 4 7-6\"/>",
    "막대": "<path stroke=\"#306BE6\" stroke-width=\"4\" stroke-linecap=\"butt\" d=\"M5 21v-9M12 21V3\"/><path stroke=\"#10AC96\" stroke-width=\"4\" stroke-linecap=\"butt\" d=\"M19 21V8\"/>",
    "산점도": "<circle cx=\"4\" cy=\"18\" r=\"2\" stroke=\"none\" fill=\"#306BE6\"/><circle cx=\"9\" cy=\"11\" r=\"2\" stroke=\"none\" fill=\"#306BE6\"/><circle cx=\"13\" cy=\"14\" r=\"2\" stroke=\"none\" fill=\"#306BE6\"/><circle cx=\"16\" cy=\"7\" r=\"2\" stroke=\"none\" fill=\"#306BE6\"/><circle cx=\"21\" cy=\"4\" r=\"2\" stroke=\"none\" fill=\"#306BE6\"/><circle cx=\"4\" cy=\"11\" r=\"2\" stroke=\"none\" fill=\"#10AC96\"/><circle cx=\"8\" cy=\"17\" r=\"2\" stroke=\"none\" fill=\"#10AC96\"/><circle cx=\"17\" cy=\"12\" r=\"2\" stroke=\"none\" fill=\"#10AC96\"/><circle cx=\"11\" cy=\"6\" r=\"2\" stroke=\"none\" fill=\"#10AC96\"/><circle cx=\"20\" cy=\"17\" r=\"2\" stroke=\"none\" fill=\"#10AC96\"/>",
    "혼합형": "<path stroke=\"#87AAFA\" stroke-width=\"4\" stroke-linecap=\"butt\" d=\"M5 21v-7M12 21V9M19 21V6\"/><path stroke=\"#0A9983\" stroke-width=\"2.2\" d=\"m2 10 7-6 6 8 7-4\"/>",
    "누적 막대": "<path stroke=\"#306BE6\" stroke-width=\"4.5\" stroke-linecap=\"butt\" d=\"M5 21v-5M12 21V10M19 21V13\"/><path stroke=\"#10AC96\" stroke-width=\"4.5\" stroke-linecap=\"butt\" d=\"M5 15v-5M12 9V3M19 12V6\"/>",
    "영역": "<path stroke=\"none\" fill=\"#9CB9FC\" d=\"M2 21V11l7-7 6 6 7-5v16Z\"/><path stroke=\"none\" fill=\"#306BE6\" d=\"M2 21V16l6-5 6 6 8-6v10Z\"/>",
    "원형": "<path stroke=\"none\" fill=\"#306BE6\" d=\"M11 2A10 10 0 1 0 22 13H11Z\"/><path stroke=\"none\" fill=\"#10AC96\" d=\"M13 2a10 10 0 0 1 9 9h-9Z\"/>",
    "logo": "<rect x=\"0\" width=\"24\" height=\"24\" rx=\"6\" fill=\"#265FED\" stroke=\"none\"/><path stroke=\"white\" stroke-width=\"2.8\" d=\"M6.5 17v-5m5.5 5V7m5.5 10V9\"/><circle cx=\"17.5\" cy=\"5\" r=\"1.6\" stroke=\"none\" fill=\"#7CF3D7\"/>"
  },
  "kinds": [
    "꺾은선",
    "막대",
    "산점도",
    "혼합형",
    "누적 막대",
    "영역",
    "원형"
  ],
  "fonts": [
    "맑은 고딕",
    "나눔스퀘어네오",
    "경기천년제목",
    "Pretendard",
    "Paperlogy"
  ],
  "markers": [
    "없음",
    "원",
    "사각형",
    "삼각형",
    "마름모",
    "십자"
  ],
  "dashes": [
    "실선",
    "파선",
    "점선",
    "일점쇄선"
  ],
  "themes": {
    "모던": [
      "#FFFFFF",
      "#23324C",
      "#DEE5F0",
      "오션",
      false
    ],
    "사이언티픽": [
      "#FFFFFF",
      "#121212",
      "#CECECE",
      "저널",
      true
    ],
    "미니멀": [
      "#FFFFFF",
      "#374151",
      "#ECEEF2",
      "모노",
      false
    ],
    "비즈니스": [
      "#F8FAFE",
      "#17345D",
      "#D0DBEA",
      "포레스트",
      false
    ],
    "다크": [
      "#16223A",
      "#F1F5FF",
      "#3B4965",
      "아이리스",
      false
    ],
    "사용자 지정": [
      "#FFFFFF",
      "#172842",
      "#DBE3EF",
      "오션",
      false
    ]
  },
  "palettes": {
    "오션": [
      "#2964E8",
      "#0DA390",
      "#F29646",
      "#8959D9",
      "#E35074",
      "#2AABC8"
    ],
    "아이리스": [
      "#714BD8",
      "#4094F5",
      "#F17197",
      "#22BFA4",
      "#FFB555",
      "#645A9B"
    ],
    "포레스트": [
      "#146C62",
      "#83B342",
      "#EEAC42",
      "#3766A5",
      "#BC5553",
      "#589EAC"
    ],
    "선셋": [
      "#EC6344",
      "#F6AB41",
      "#9F5095",
      "#3F7292",
      "#48AB83",
      "#4650BA"
    ],
    "모노": [
      "#182339",
      "#586478",
      "#8994A6",
      "#B5BBC4",
      "#424952",
      "#717781"
    ],
    "저널": [
      "#0072B2",
      "#D55E00",
      "#009E73",
      "#CC79A7",
      "#E69F00",
      "#56B4E9"
    ]
  },
  "density": [
    "자동",
    "전체 표시",
    "N개마다"
  ],
  "ticks": [
    "자동 생성",
    "원본 데이터",
    "직접 지정"
  ],
  "grids": [
    "표시 눈금",
    "전체 데이터"
  ],
  "formats": [
    "일반 숫자",
    "지수 표기"
  ]
};
