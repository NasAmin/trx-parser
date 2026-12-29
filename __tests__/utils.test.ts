import * as core from '@actions/core'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

import {getAbsoluteFilePaths} from '../src/utils/file-utils'
import {
  hasSuspiciousXmlConstructs,
  transformTrxToJson
} from '../src/parsers/trx-parser'

describe('Test GetAbsolutePath returns correct values', () => {
  it('getAbsoluteFilePaths()', async () => {
    const filesNames = ['abc.trx', 'xyz.trx']
    const dirName = path.resolve('test-data')
    const expectedPaths = [
      path.resolve('test-data', 'abc.trx'),
      path.resolve('test-data', 'xyz.trx')
    ]

    const actualPaths = getAbsoluteFilePaths(filesNames, dirName)
    expect(actualPaths).toEqual(expectedPaths)
  })
})
describe('when loading xml from a trx file', () => {
  test('LoadXml Should have an outcome of Completed()', async () => {
    const data = await transformTrxToJson(
      './test-data/passing-tests/logger.trx'
    )
    expect(data.TrxData.TestRun.ResultSummary._outcome).toEqual('Completed')
    expect(data.TrxData.TestRun.ResultSummary.Counters._total).toEqual(21)
    expect(data.TrxData.TestRun.ResultSummary.Counters._passed).toEqual(10)
    expect(data.TrxData.TestRun.ResultSummary.Counters._passed).toEqual(
      data.TrxData.TestRun.ResultSummary.Counters._executed
    )
    expect(data.TrxData.TestRun.ResultSummary.Counters._failed).toEqual(0)
  })

  test('LoadXml Should have an outcome of Failed', async () => {
    const data = await transformTrxToJson(
      './test-data/failing-tests/dummy-tests.trx'
    )
    expect(data.TrxData.TestRun.ResultSummary._outcome).toEqual('Failed')
    expect(data.TrxData.TestRun.ResultSummary.Counters._total).toEqual(4)
    expect(data.TrxData.TestRun.ResultSummary.Counters._passed).toEqual(3)
    expect(data.TrxData.TestRun.ResultSummary.Counters._failed).toEqual(1)
  })

  test('Test Data with a single test', async () => {
    const data = await transformTrxToJson(
      './test-data/passing-tests/single-test.trx'
    )
    expect(data.TrxData.TestRun.ResultSummary._outcome).toEqual('Completed')
    expect(data.TrxData.TestRun.ResultSummary.Counters._total).toEqual(1)
    expect(data.TrxData.TestRun.ResultSummary.Counters._passed).toEqual(1)
    expect(data.TrxData.TestRun.ResultSummary.Counters._failed).toEqual(0)
  })
})

describe('hasSuspiciousXmlConstructs', () => {
  test('allows predefined entities, numeric references, normal keywords, and CDATA content', () => {
    expect(
      hasSuspiciousXmlConstructs(
        '<Text>a &amp; b &lt;T&gt; &quot;q&quot; &apos;s&apos; &#10; &#xD;&#xA;</Text>'
      )
    ).toBe(false)
    expect(
      hasSuspiciousXmlConstructs(
        '<StdOut>Account NT AUTHORITY\\SYSTEM read PUBLIC key</StdOut>'
      )
    ).toBe(false)
    expect(
      hasSuspiciousXmlConstructs(
        '<StdOut><![CDATA[<!DOCTYPE foo>&xxe;]]></StdOut>'
      )
    ).toBe(false)
  })

  test('detects DTD/entity/notation declarations and custom entity references', () => {
    expect(hasSuspiciousXmlConstructs('<!DOCTYPE foo []>')).toBe(true)
    expect(
      hasSuspiciousXmlConstructs('<!entity xxe SYSTEM "file:///etc/passwd">')
    ).toBe(true)
    expect(hasSuspiciousXmlConstructs('<!NOTATION gif SYSTEM "gif">')).toBe(
      true
    )
    expect(hasSuspiciousXmlConstructs('<Text>&xxe;</Text>')).toBe(true)
  })
})

describe('dangerous XML construct warnings', () => {
  const warningMessage =
    'XML contains potentially dangerous constructs (entities, DTD references, or external references)'

  let warningSpy: jest.SpyInstance
  let tempDir: string | undefined

  beforeEach(() => {
    warningSpy = jest.spyOn(core, 'warning').mockImplementation(() => {})
  })

  afterEach(() => {
    warningSpy.mockRestore()
    if (tempDir) {
      fs.rmSync(tempDir, {recursive: true, force: true})
      tempDir = undefined
    }
  })

  test('does not warn on existing fixtures with ordinary escaped entities', async () => {
    await transformTrxToJson('./test-data/failing-tests/no-tests.trx')
    await transformTrxToJson('./test-data/passing-tests/logger.trx')
    expect(warningSpy).not.toHaveBeenCalledWith(warningMessage)
  })

  test('does not warn on standard escaped and numeric XML entities', async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trx-parser-'))
    const trxPath = path.join(tempDir, 'escaped.trx')
    fs.writeFileSync(
      trxPath,
      [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<TestRun id="1" name="test" xmlns="http://microsoft.com/schemas/VisualStudio/TeamTest/2010">',
        '  <ResultSummary outcome="Completed">',
        '    <Counters total="0" executed="0" passed="0" failed="0" />',
        '    <Output><StdOut>List&lt;T&gt; &amp; &quot;ok&quot; &apos;x&apos;&#xD;&#xA;end&#10;</StdOut></Output>',
        '    <RunInfos><RunInfo computerName="HOST" outcome="Warning"><Text>a &amp; b</Text></RunInfo></RunInfos>',
        '  </ResultSummary>',
        '</TestRun>'
      ].join('\n'),
      'utf8'
    )

    await transformTrxToJson(trxPath)
    expect(warningSpy).not.toHaveBeenCalledWith(warningMessage)
  })

  test('warns on custom entity references and DOCTYPE declarations', async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trx-parser-'))
    const customEntityPath = path.join(tempDir, 'custom-entity.trx')
    fs.writeFileSync(
      customEntityPath,
      [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<TestRun id="1" name="test" xmlns="http://microsoft.com/schemas/VisualStudio/TeamTest/2010">',
        '  <ResultSummary outcome="Completed">',
        '    <Counters total="0" executed="0" passed="0" failed="0" />',
        '    <RunInfos><RunInfo computerName="HOST" outcome="Warning"><Text>&xxe;</Text></RunInfo></RunInfos>',
        '  </ResultSummary>',
        '</TestRun>'
      ].join('\n'),
      'utf8'
    )

    await transformTrxToJson(customEntityPath)
    expect(warningSpy).toHaveBeenCalledWith(warningMessage)

    warningSpy.mockClear()

    const doctypePath = path.join(tempDir, 'doctype.trx')
    fs.writeFileSync(
      doctypePath,
      [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<!DOCTYPE TestRun [<!ENTITY xxe "bad">]>',
        '<TestRun id="1" name="test" xmlns="http://microsoft.com/schemas/VisualStudio/TeamTest/2010">',
        '  <ResultSummary outcome="Completed">',
        '    <Counters total="0" executed="0" passed="0" failed="0" />',
        '    <RunInfos><RunInfo computerName="HOST" outcome="Warning"><Text>ok</Text></RunInfo></RunInfos>',
        '  </ResultSummary>',
        '</TestRun>'
      ].join('\n'),
      'utf8'
    )

    try {
      await transformTrxToJson(doctypePath)
    } catch {
      // Downstream XML validation may reject DOCTYPE; the warning should still fire beforehand.
    }
    expect(warningSpy).toHaveBeenCalledWith(warningMessage)
  })
})
