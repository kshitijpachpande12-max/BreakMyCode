n = int(input())
a = list(map(int, input().split()))
answer = 0
for i in range(n):
    for j in range(i + 1, n):
        if a[i] > a[j]:
            answer += 1
print(answer)
