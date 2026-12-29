# AeroEarth Paraglider

실제 지형 위를 나는 브라우저용 3D 패러글라이딩 시뮬레이터입니다. React, Three.js, Vite로 만들었고 방향키로 조종합니다. Google 지도 키 없이도 실행되며, 키를 넣으면 Google 3D 지형과 장소 검색이 켜집니다.

## 설치와 실행

Node.js(20.19 이상 또는 22.12 이상)와 [Bun](https://bun.sh)이 필요합니다.

```bash
git clone https://github.com/Andyssshin/paragliding.git
cd paragliding
bun install
bun run dev
```

브라우저에서 <http://localhost:3000>을 엽니다.

npm을 쓴다면 Bun 없이 `npm install`과 `npm run dev`로도 실행할 수 있습니다. 아래 명령의 `bun run`도 `npm run`으로 바꿔 쓰면 됩니다. 다만 저장소에는 Bun 잠금 파일(`bun.lock`)만 있으므로, 같은 패키지 버전으로 설치하려면 Bun을 쓰세요.

| 명령 | 하는 일 |
| --- | --- |
| `bun run dev` | 개발 서버 실행 (포트 3000, 같은 네트워크의 다른 기기에서도 접속 가능) |
| `bun run build` | `dist/`에 배포용 빌드 생성 |
| `bun run build:page` | `dist-page/`에 외부 지도 접속이 필요 없는 단독 페이지 생성 |
| `bun run preview` | 빌드 결과 미리 보기 (포트 4173) |
| `bun run lint` | TypeScript 타입 검사 |
| `bun run test` | 자동 테스트 실행 |

## 지도 키 설정

키는 선택 사항입니다. 키 유무에 따라 다음이 달라집니다.

| | 키 없음 | 키 있음 |
| --- | --- | --- |
| 지형 | 위성 지형 | 3D Tiles(기본), Maps 3D, 위성 지형 중 선택 |
| 이륙 장소 | 기본 활공장 5곳 | 기본 활공장과 장소 검색 |

1. [Google Cloud 콘솔](https://console.cloud.google.com/google/maps-apis)에서 결제가 설정된 프로젝트를 준비합니다. 사용량에 따라 요금이 나올 수 있습니다.
2. 아래 API를 사용 설정합니다.

   | API | 쓰이는 곳 |
   | --- | --- |
   | Map Tiles API | 3D Tiles 지형, Google 위성 사진 |
   | Maps JavaScript API | Maps 3D 지형, 장소 검색과 고도 조회의 기반 |
   | Places API (New) | 장소 검색 |
   | Elevation API | 검색한 장소와 위성 지형의 고도 |

3. API 키를 만들고 예시 파일을 복사합니다.

   ```bash
   cp .env.example .env.local
   ```

4. `.env.local`의 `VITE_GOOGLE_MAPS_API_KEY`에 키를 넣고 개발 서버를 다시 시작합니다. 배포용이라면 다시 빌드합니다.

주의할 점:

- `.env.local`은 `.gitignore`에 들어 있습니다. 실제 키를 `.env.example`이나 코드에 적지 마세요.
- `VITE_`로 시작하는 값은 브라우저로 전달되는 코드에 포함됩니다. Google Cloud 콘솔에서 허용할 웹사이트(예: `http://localhost:3000`)와 위 네 가지 API로 키 사용을 제한하세요.
- 결제 주소가 유럽경제지역(EEA)이면 Map Tiles API의 일부 콘텐츠가 제공되지 않을 수 있습니다. [Google 안내](https://developers.google.com/maps/documentation/tile/get-api-key)를 확인하세요.
- `.env.example`의 `GEMINI_API_KEY`와 `APP_URL`은 현재 앱 코드에서 쓰지 않으므로 그대로 두어도 됩니다.

## 단독 페이지 빌드

`bun run build:page`는 외부 지도 서버에 접속할 수 없는 곳에 올릴 정적 페이지를 만듭니다.

- 기본 활공장 5곳의 위성 사진과 고도를 `standalone/terrain/`에서 함께 담습니다.
- Google 3D 지형과 장소 검색은 빠집니다. `.env.local`에 지도 키가 있어도 결과물에 넣지 않습니다.
- 파일을 직접 열지 말고 웹 서버로 여세요. 예: `bun run preview --outDir dist-page`
- `src/data/launchSites.ts`의 활공장 좌표를 바꾸거나 추가하면 `scripts/bake_terrain.py`에도 반영하고 다시 실행하세요. 실행 방법은 파일 맨 위에 있습니다.

데이터 출처: Copernicus Sentinel-2(2022–2024년 데이터를 가공), [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)(AWS Open Data).

## 조작 키

비행을 시작한 뒤, 설정 창과 검색 창이 닫혀 있을 때 동작합니다.

| 키 | 동작 |
| --- | --- |
| `←` / `→` | 좌선회 / 우선회. 써멀 안에서 누르고 있으면 써멀링 |
| `↑` | 스피드바 가속. 선회나 브레이크와 함께 누르면 적용되지 않음 |
| `↓` | 브레이크 감속 |
| `C` | 카메라 전환 (추적 → 1인칭 → 윙팁) |
| `M` | 소리 켜기/끄기 |
| `H` | 조종 패널 열기/닫기 |
| `R` | 현재 활공장에서 다시 이륙 |

추적 카메라에서는 화면을 드래그해 주변을 둘러볼 수 있습니다. 화면 아래 방향 버튼으로도 조종할 수 있습니다.

## 주요 기능

- **기체 선택:** 9개 브랜드의 크로스컨트리 글라이더 29종(EN B, C, D). 활공비와 속도 범위가 비행에 반영됩니다.
- **활공장:** 샤모니, 인터라켄, 욀뤼데니즈, 양평 유명산, 토리 파인즈. 지도 키가 있으면 검색한 장소의 상공 650m에서도 시작할 수 있습니다.
- **비행 물리:** 바람과 돌풍, 능선 상승풍, 써멀과 그 주변의 하강기류를 계산합니다.
- **비행 시각:** 시각을 고르면 태양 위치, 하늘색, 조명이 바뀝니다.
- **계기판:** 속도, 고도, 승강률, 바람, 방위와 비행 상태를 보여 주고, 승강률에 따라 바리오 소리를 냅니다.
- **비행 기록:** 착륙하거나 비행을 중단하면 비행 시간과 거리를 보여 줍니다.

키가 없을 때 쓰는 위성 지형은 Esri 또는 EOX 위성 사진과 Open-Meteo 고도 데이터를 인터넷에서 받아옵니다.
