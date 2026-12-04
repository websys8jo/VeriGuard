# P4 규칙 개선 실험

P1·P2·P3의 저장소 결과를 수정 전 기준으로 사용해 DNA·Jigsaw의 규칙 문장 3개를 개선하고, 같은 글 집합에서 검색·판정 전후를 비교했다. 화면 개발은 이 실험의 범위에 포함하지 않았다.

## 먼저 볼 파일

| 파일 | 내용 |
| --- | --- |
| [P4_RESULTS.md](P4_RESULTS.md) | dev·test의 ROC-AUC·PR-AUC·F1, 바로잡은 오판과 새 오판, 평가 한계 |
| [decision_log.md](decision_log.md) | 선택지·근거·결정·영향을 남긴 의사결정 기록 |
| [dev_frozen_configuration.json](dev_frozen_configuration.json) | test 평가 전에 dev에서 고정한 문장 3개, 프롬프트, τ, 판정 임계값 |
| [DEV_RESULTS.md](DEV_RESULTS.md) | 12월 3일 중간 분석 기록. 현재 결론은 `P4_RESULTS.md`를 기준으로 확인 |

## 공유한 결과 파일

- `comparisons/`: DNA·Jigsaw의 검색 고정·갱신 dev/test 지표와 글별 판정 변화. `*_metrics.json`은 집계, `*_flips.csv`는 바로잡은 오판·새 오판의 근거다.
- `experiments/`: dev에서 확정한 DNA 의료·재무, Jigsaw 광고 규칙의 글별 최종 확률(`*_final.csv`), 유사도 재현 오차(`*_similarity_summary.json`), 후보 변화·집계 검증 기록. 대형 탐색용 중간 행렬은 제외했다.
- `ablation_*_dev.csv`: 기본·규칙 제외·규칙 문장만·문장+예시 조건의 dev 비교와 표본 수.
- `whatif/`: τ·판정 임계값·규칙 우선순위를 각각 바꾼 dev 비교. 기본 설정은 변경하지 않았다.
- `reference_inputs/`: P1 원본 유사도 스냅샷(`p1_{dna,jigsaw}_similarity.csv`), P2 담당자가 제공한 B default 후보별 점수와 B 예시. 원본 P2 `judgments.csv` 및 P3 진단은 상위 `shared_outputs/p2`, `shared_outputs/p3`에 있다.
- `pipeline/p4_*.py`: 유사도 재현, 후보·BFS 갱신, 팀 판정, 동일 글 전후 비교에 사용한 코드. 이 커밋에는 재현 코드와 실험 탐색 코드가 함께 있으며, 최종 결론은 `P4_RESULTS.md`에 명시된 파일만 사용한다.

## 재현 및 해석 기준

DNA와 Jigsaw의 P1 Kaggle 입력 방식을 각각 재현했다. Jigsaw는 팀이 통일한 `shared_inputs/rule_similarity/jigsaw_texts.csv`의 저장소 버전이 원본 P1 입력과 일치한다. 로컬에서 달랐던 작업본은 공유하지 않았다.

`baseline_manifest.json`은 원래 Windows CRLF 파일의 해시와, 내용이 같은 저장소 LF 파일의 해시를 함께 기록한다. P2·P3 행과 값은 전 건 같으며 줄바꿈만 다르다. 같은 P2 후보 점수를 BFS·τ로 재집계한 결과도 dev·test 전 건에서 일치했다.

GitHub에서 전체 모델 계산을 재실행할 때는 `shared_inputs/rule_similarity/`의 텍스트·규칙·분할 파일과 이 폴더의 P1 원본 유사도 스냅샷을 `data/processed/`의 대응 파일명으로 준비해야 한다. 이 경로는 Git에서 제외되어 있다. 이미 공유한 결과를 검토하는 데는 모델 재실행이 필요하지 않다.

test 결과를 보고 규칙 문장·프롬프트·τ·임계값을 다시 선택하지 않았다. 다만 검색 고정 test를 먼저 확인하고 P1 코드를 받은 뒤 동일한 test 집합에서 검색 갱신 조건을 순차 평가했으므로, 엄격한 의미의 단일 test 공개로 표현하지 않는다. 모델 revision도 원래 P1 노트북에서 고정되지 않았다.
