s = input().strip()
answer = 0
for ch in s:
    if s.count(ch) == 1:
        answer += 1
print(answer)
