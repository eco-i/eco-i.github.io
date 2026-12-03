# 근무모아 3차 깊이8 — 2026-12-03 조건부 마무리 (3-8-54~58 범위 재조정)

## 결정
사용자와 합의한 5개 마무리 작업을 3-8-58에서 조건부 종료한다. 전체 NOT CLEAN / RELEASE BLOCKED / 운영 배포 승인 없음. 기존 실제 원본 동등 서버 E2E 기준으로 마지막 공식 완료는 3-8-53이며 예약된 원래 3-8-54 E2E는 미충족/보류. 이번 54~58 번호는 범위를 재조정한 마무리 작업의 번호이지 기존 E2E 완료 증거가 아니다. 추가 반복 QA, PowerShell, 운영 SQL 수집, 로컬 DDL 구축은 중단. 필요한 경우 명시적 별도 재개.

## 고정 제품 기준
- 운영 main: cc78992a59de8886c98b3de3b74e94e812eb7d7f (변경 없음).
- 검수 제품 수정 커밋: d626bd90161fca6a545528902c70f9892b80eeef.
- index.html blob 57b571d4fc15e91e14b15ca444b4913ce3b7246c; maintenance JS f8e8e469503d0abf53844aa85188b15b09a95238; version.json 87bd65eda43e3cac2374b28f8ed4716ccb30c6ea.
- QA APP_VERSION 및 version.json ver20261018-2313 유지; 출시 버전/이력 미확정. main HTML ver20261029-1500, main version.json ver20261029-1408 차이 별도 확인 대상. 배포하지 않음.
- 11월 초과근무 개정 기준 정정 사용자 지시(12-01): 현행 유지, qa-round3-overtime-integration-20261107 별도 보류, 통합/배포 금지.

## 5개 작업 결과
| 번호 | 범위 | 결과 |
|---|---|---|
| 54 | main/QA/공통조상 비교 | 운영 수정 누락 4곳(사내일정 표시 2곳, 휴근 조회 및 오류표시 2곳) 확인. NOT CLEAN |
| 55 | 기존 37종 기록 및 수정 대상 파일 존재 확인 | 5 HIGH/22 MEDIUM/10 LOW, 수정안 보존. 개별 실 E2E 미검증 |
| 56 | 최소 변경 | QA index.html 1개만 변경(45행 추가/35행 삭제). 네 곳 외 원본 동일, 기존 인사배치 휴근 가드 및 초과근무 코드 유지. 격리 JS 22/22 기대 결과(원본 결함 재현 1 포함), 인라인 구문 2/2. 운영 반영 아님 |
| 57 | 코드/자동검수 및 서버 계약 대조 | 전체 JS 3개 구문 통과, 정적 ID 486 중복 0. 직접 literal RPC 73종 중 과거 원본 public 이름 일치 69종, 4종 없음. 동적 호출 제외. 전체 NOT CLEAN |
| 58 | 최종 종료심사 | 작업 범위 조건부 종료. 운영 배포 차단 유지 |

## 자동검수
제품 수정 커밋 d626bd9 기준 실제 GitHub Actions push run 21개: 성공 19, 실패 2, 실행 중 0 (12-03 확인).
- https://github.com/eco-i/eco-i.github.io/actions/runs/47037010997 실제 로그 SOAK_TOTAL attempted=35 passed=35 failed=0. 합성 브라우저/API 시나리오.
- https://github.com/eco-i/eco-i.github.io/actions/runs/47037010924 FAIL_CLOSED_RPC_RECOVERY_CONTRACT: production main commit drift.
- https://github.com/eco-i/eco-i.github.io/actions/runs/47037010794 SNAPSHOT_STALE: only authorized read-only catalog refresh can renew the 7-day source observation.
- 안전 게이트 완화/스냅샷 임의 갱신 없음. 합성 시험 성공은 원본 동등 전체 서버/실기기 E2E 통과를 의미하지 않는다.

## 잔여 위험 및 배포 금지
1. 사용자 확보 운영 함수 정의 CSV 3개를 오프라인에서 재대조(214 고유 시그니처); 현재 서버 실측은 아님. 원본에 admin_restore_data_v2, admin_reset_data_v2, admin_restore_safety_backup_v2, list_holiday_work_eligibility_v2 없음. admin_set_holiday_work_enabled_v2는 원본 3인자, QA 4인자. 기존 3종 복구 보류 및 QA 휴근 CAS 의존성 기록 유지. 함수를 설치하거나 CAS를 제거하지 않음.
2. 전체 후보를 그대로 배포하면 휴근 가능 설정 조회/저장 및 이에 의존하는 기능이 막힐 수 있음. 고위험 결함 5종 실증 미완료; 실제 모바일 사진 picker, 전체 업무 스키마/RLS/Auth/Realtime/동시성 등 미검증.
3. 기존 집계 37종 유지. 54에서 발견하고 56에서 수정한 운영 변경 누락 네 코드 위치는 별도 후보 회귀 위험으로 기록하며 기존 제품 결함 집계에 임의 합산하지 않음. 코드 보존은 동작 보증 아님.
4. 사용자 개인 PC 독립 QA 18-20 보류(계획 7/8 항목 기준 87.5%, 실제 완성률 아님). 중복 제외 기존 파일 21개(미완성 PREVIEW 포함) 및 새 stage1 rollback SQL 보존, 실행하지 않음. 원본 자료/직원 데이터 GitHub에 업로드하지 않음. 스키마 자료는 전체 데이터 백업 아님.
5. 운영 main, 운영 DB 및 직원 데이터 변경/배포 0. QA 브랜치 제품과 기록만 수정. 현재 운영본 유지 권고. 이후 배포 필요 시 최신 main 기준 최소 변경 선택, 관련 계약 최신 확인 및 회귀시험, 별도 사용자 배포 승인 필요. 현재 조건부 종료는 잔여 위험 수용/배포 승인 아님.
