import { expect, test } from 'vitest'
import { parseMapSql } from './parse.ts'

const line = (values: string) => `INSERT INTO \`x_world\` VALUES (${values});`

test('reads a village with an alliance', () => {
  const sql = line("35480,-9,112,3,42944,'North Hold',6060,'Aldric',117,'TD',96,NULL,TRUE,NULL,NULL,NULL")
  expect(parseMapSql(sql)).toEqual([
    {
      x: -9,
      y: 112,
      name: 'North Hold',
      travianPlayerId: 6060,
      playerName: 'Aldric',
      travianAllianceId: 117,
      allianceTag: 'TD',
      population: 96,
    },
  ])
})

test('reads alliance id 0 as no alliance', () => {
  const [village] = parseMapSql(
    line("32677,-5,119,3,44129,'Hill',6879,'Bera',0,'',11,NULL,TRUE,NULL,NULL,NULL"),
  )
  expect(village).toMatchObject({ travianAllianceId: null, allianceTag: null })
})

test('reads names containing commas, brackets and quotes', () => {
  const [village] = parseMapSql(
    line("1,0,0,1,2,'A, (B); C\\'s ''D''',3,'O\\\\Neil',0,'',5,NULL,FALSE,NULL,NULL,NULL"),
  )
  expect(village).toMatchObject({ name: "A, (B); C's 'D'", playerName: 'O\\Neil' })
})

test('reads every line and ignores blank ones', () => {
  const sql = [
    line("1,0,0,1,2,'A',3,'P',0,'',5,NULL,TRUE,NULL,NULL,NULL"),
    '',
    line("2,1,0,1,3,'B',3,'P',0,'',7,NULL,FALSE,NULL,NULL,NULL"),
    '',
  ].join('\r\n')
  expect(parseMapSql(sql).map((village) => village.name)).toEqual(['A', 'B'])
})

test('refuses a line it does not understand, naming the line', () => {
  const good = line("1,0,0,1,2,'A',3,'P',0,'',5,NULL,TRUE,NULL,NULL,NULL")
  expect(() => parseMapSql(`${good}\n<html>Maintenance</html>`)).toThrow('line 2')
  expect(() => parseMapSql(line("1,x,0,1,2,'A',3,'P',0,'',5"))).toThrow('line 1')
  expect(() => parseMapSql(line("1,0,0,1,2,'A,3,4"))).toThrow('line 1')
})
